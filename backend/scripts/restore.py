"""把 backup.py 產生的備份還原到一個「已套用遷移檔、資料表是空的」Supabase 專案。

用法：
    python restore.py <備份資料夾> --env-file .env.prod            # 只檢查與預覽，不寫入（預設）
    python restore.py <備份資料夾> --env-file .env.prod --apply --confirm-ref <專案編號>

--env-file 需要：SUPABASE_URL、SUPABASE_SECRET_KEY、SUPABASE_DIRECT_CONNECTION_STRING（Session pooler）。
--apply 一定要同時給 --confirm-ref，且必須等於 SUPABASE_URL 裡的專案編號，避免還原到錯的專案。

做法與限制（見 docs/data_model.md「備份格式」）：
- 目標的 projects、project_members、categories、tags、events、event_tags、event_revisions、audit_log
  必須全部是空的，否則拒絕。這是為了防止蓋掉正在使用的資料。
- 使用者以 email 對應：目標已有同 email 的帳號就沿用它（保留目標的角色、狀態與名稱，不覆蓋）；
  沒有的就用管理 API 建立登入身分（隨機密碼，不印出、不保存），再把備份的 profile 欄位寫上去。
  **備份沒有密碼，還原出來的帳號要由管理者重設密碼才能登入。**
- 已被「移除」的帳號（removed_at 有值）沒有登入身分，profile 以原本的 id 還原。
- 所有引用使用者 id 的欄位（含修改紀錄快照與稽核紀錄的 detail、target_id）都換成新的 id。
- 資料寫入在同一個交易內，並在該交易中關閉觸發器（修改紀錄與稽核紀錄要原樣還原，不能重新產生）；
  失敗就整個回復。登入身分是在交易之前建立的，失敗時會留在目標，重跑會沿用。
- 還原後逐表比對內容（以資料庫做集合差集，不只筆數）並檢查外鍵沒有孤兒。
- 不把資料內容印到 log，只印表名與筆數。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import secrets
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable

import psycopg
from psycopg import sql

import backup

TABLE_ORDER = [t for t, _ in backup.TABLES]
MUST_BE_EMPTY = [t for t in TABLE_ORDER if t != "profiles"]
IDENT = re.compile(r"^[a-z_][a-z0-9_]*$")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

HttpPost = Callable[[str, dict[str, str], bytes], tuple[int, bytes]]


class RestoreError(Exception):
    """還原失敗。訊息不含金鑰、密碼與資料內容。"""


def parse_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^([A-Z][A-Z0-9_]*)=(.*)$", line.strip())
        if m:
            out[m.group(1)] = m.group(2).strip().strip('"')
    return out


def project_ref(url: str) -> str:
    m = re.match(r"^https://([a-z0-9]+)\.supabase\.co/?$", url or "")
    if not m:
        raise RestoreError("SUPABASE_URL 格式不符，無法取得專案編號")
    return m.group(1)


def load_backup(directory: Path) -> dict[str, list[dict]]:
    """讀備份並驗證 manifest：版本、每個檔案的 sha256 與筆數。任何不符就拒絕。"""
    try:
        manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise RestoreError("讀不到 manifest.json")
    if manifest.get("schema_version") != backup.SCHEMA_VERSION:
        raise RestoreError(f"不認得的備份版本：{manifest.get('schema_version')}")
    tables: dict[str, list[dict]] = {}
    for name in TABLE_ORDER:
        info = manifest.get("tables", {}).get(name)
        if info is None:
            raise RestoreError(f"manifest 缺少 {name}")
        try:
            raw = (directory / f"{name}.json").read_bytes()
        except OSError:
            raise RestoreError(f"缺少檔案 {name}.json")
        if hashlib.sha256(raw).hexdigest() != info["sha256"]:
            raise RestoreError(f"{name}.json 的檢查碼不符，檔案可能被改過或損毀")
        rows = json.loads(raw)
        if len(rows) != info["rows"]:
            raise RestoreError(f"{name}.json 的筆數與 manifest 不符")
        tables[name] = rows
    return tables


def remap(value, mapping: dict[str, str]):
    """遞迴把「整個字串剛好等於舊使用者 id」的值換成新的 id（字典的鍵不動）。"""
    if isinstance(value, str):
        return mapping.get(value, value)
    if isinstance(value, list):
        return [remap(v, mapping) for v in value]
    if isinstance(value, dict):
        return {k: remap(v, mapping) for k, v in value.items()}
    return value


def plan_users(profiles: list[dict], target_by_email: dict[str, str]) -> dict:
    """決定每個備份帳號怎麼處理。

    matched：目標已有同 email 的帳號，沿用（舊 id → 目標 id）。
    to_create：沒有登入身分，要建立（email 清單）。
    removed：已被移除的帳號，原 id 還原。
    """
    matched: dict[str, str] = {}
    to_create: list[dict] = []
    removed: list[str] = []
    for p in profiles:
        if p.get("removed_at"):
            removed.append(p["id"])
        elif p["email"] in target_by_email:
            matched[p["id"]] = target_by_email[p["email"]]
        else:
            to_create.append(p)
    return {"matched": matched, "to_create": to_create, "removed": removed}


def default_http_post(url: str, headers: dict[str, str], body: bytes) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def create_login(base_url: str, key: str, profile: dict, http_post: HttpPost) -> str:
    """建立登入身分（隨機密碼，不回傳也不保存）。回傳新的 user id。"""
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    body = json.dumps(
        {
            "email": profile["email"],
            "password": secrets.token_urlsafe(32),
            "email_confirm": True,
            "user_metadata": {"display_name": profile["display_name"]},
        }
    ).encode()
    status, resp = http_post(f"{base_url}/auth/v1/admin/users", headers, body)
    if status not in (200, 201):
        detail = ""
        try:
            detail = str(json.loads(resp).get("msg", ""))[:100]
        except Exception:
            pass
        raise RestoreError(f"建立登入身分失敗：HTTP {status} {detail}".strip())
    new_id = json.loads(resp).get("id", "")
    if not UUID_RE.match(new_id):
        raise RestoreError("建立登入身分的回應沒有有效的 id")
    return new_id


def table_columns(cur, table: str) -> list[str]:
    cur.execute(
        "select column_name from information_schema.columns where table_schema='public' and table_name=%s order by ordinal_position",
        (table,),
    )
    return [r[0] for r in cur.fetchall()]


def count_rows(cur, table: str) -> int:
    cur.execute(sql.SQL("select count(*) from {}").format(sql.Identifier("public", table)))
    return cur.fetchone()[0]


def non_empty_tables(cur) -> list[str]:
    return [t for t in MUST_BE_EMPTY if count_rows(cur, t) > 0]


def insert_sql(table: str) -> sql.Composed:
    override = sql.SQL(" OVERRIDING SYSTEM VALUE") if table == "audit_log" else sql.SQL("")
    t = sql.Identifier("public", table)
    return sql.SQL("INSERT INTO {t}{o} SELECT * FROM jsonb_populate_recordset(NULL::{t}, %s::jsonb)").format(t=t, o=override)


def apply_restore(cur, remapped: dict[str, list[dict]], created_ids: set[str], matched_ids: set[str]) -> None:
    """在目前的交易內寫入。呼叫者負責 begin／commit／rollback。"""
    cur.execute("SET LOCAL session_replication_role = replica")
    cur.execute("SHOW session_replication_role")
    if cur.fetchone()[0] != "replica":
        raise RestoreError("無法關閉觸發器（session_replication_role），還原中止")

    profiles = remapped["profiles"]
    new_rows = [p for p in profiles if p["id"] in created_ids]
    removed_rows = [p for p in profiles if p.get("removed_at")]
    if new_rows:
        cols = table_columns(cur, "profiles")
        set_cols = [c for c in new_rows[0].keys() if c not in ("id", "email")]
        for c in set_cols:
            if c not in cols or not IDENT.match(c):
                raise RestoreError(f"profiles 備份有目標沒有的欄位：{c}")
        assigns = sql.SQL(", ").join(sql.SQL("{c} = r.{c}").format(c=sql.Identifier(c)) for c in set_cols)
        cur.execute(
            sql.SQL(
                "UPDATE public.profiles p SET {a} FROM jsonb_populate_recordset(NULL::public.profiles, %s::jsonb) r WHERE p.id = r.id"
            ).format(a=assigns),
            (json.dumps(new_rows),),
        )
    if removed_rows:
        cur.execute(insert_sql("profiles"), (json.dumps(removed_rows),))
    for table in TABLE_ORDER[1:]:
        if remapped[table]:
            cur.execute(insert_sql(table), (json.dumps(remapped[table]),))
    cur.execute(
        "select setval(pg_get_serial_sequence('public.audit_log','id'), greatest((select coalesce(max(id),0) from public.audit_log), 1), (select count(*) > 0 from public.audit_log))"
    )


def verify(cur, remapped: dict[str, list[dict]], keep_ids: set[str]) -> list[str]:
    """逐表比對內容與外鍵孤兒。回傳問題清單（空代表全部一致）。keep_ids：沿用目標既有、不比對的 profile。"""
    problems: list[str] = []
    for table in TABLE_ORDER:
        rows = [r for r in remapped[table] if not (table == "profiles" and r["id"] in keep_ids)]
        payload = json.dumps(rows)
        t = sql.Identifier("public", table)
        where = sql.SQL(" WHERE t.id <> ALL(%s::uuid[])") if table == "profiles" else sql.SQL("")
        params_target = (list(keep_ids),) if table == "profiles" else ()
        q_extra = sql.SQL(
            "SELECT count(*) FROM (SELECT to_jsonb(t) FROM {t} t{w} EXCEPT SELECT to_jsonb(r) FROM jsonb_populate_recordset(NULL::{t}, %s::jsonb) r) x"
        ).format(t=t, w=where)
        q_missing = sql.SQL(
            "SELECT count(*) FROM (SELECT to_jsonb(r) FROM jsonb_populate_recordset(NULL::{t}, %s::jsonb) r EXCEPT SELECT to_jsonb(t) FROM {t} t{w}) x"
        ).format(t=t, w=where)
        cur.execute(q_extra, params_target + (payload,))
        extra = cur.fetchone()[0]
        cur.execute(q_missing, (payload,) + params_target)
        missing = cur.fetchone()[0]
        cur.execute(
            sql.SQL("SELECT count(*) FROM {t} t{w}").format(t=t, w=where),
            params_target,
        )
        total = cur.fetchone()[0]
        ok = extra == 0 and missing == 0 and total == len(rows)
        print(f"{table}: 備份 {len(rows)} 列，目標 {total} 列，" + ("內容一致" if ok else f"不一致（目標多 {extra}、缺 {missing}）"))
        if not ok:
            problems.append(f"{table} 內容不一致")

    cur.execute(
        """
        select c.conrelid::regclass::text,
               c.confrelid::regclass::text,
               (select array_agg(a.attname order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord)
                  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum),
               (select array_agg(a.attname order by k.ord) from unnest(c.confkey) with ordinality k(attnum, ord)
                  join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum)
        from pg_constraint c
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace
          and c.confrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
        """
    )
    fks = cur.fetchall()
    orphans = 0
    for child, parent, ccols, pcols in fks:
        child_t = sql.SQL(".").join(sql.Identifier(p) for p in child.replace('"', "").split("."))
        parent_t = sql.SQL(".").join(sql.Identifier(p) for p in parent.replace('"', "").split("."))
        not_null = sql.SQL(" AND ").join(sql.SQL("c.{} IS NOT NULL").format(sql.Identifier(c)) for c in ccols)
        join = sql.SQL(" AND ").join(
            sql.SQL("p.{} = c.{}").format(sql.Identifier(pc), sql.Identifier(cc)) for cc, pc in zip(ccols, pcols)
        )
        cur.execute(
            sql.SQL("SELECT count(*) FROM {c} c WHERE {nn} AND NOT EXISTS (SELECT 1 FROM {p} p WHERE {j})").format(
                c=child_t, nn=not_null, p=parent_t, j=join
            )
        )
        orphans += cur.fetchone()[0]
    print(f"外鍵檢查：{len(fks)} 條，孤兒 {orphans} 列")
    if orphans:
        problems.append(f"外鍵有 {orphans} 列孤兒")
    return problems


def run(
    directory: Path,
    env: dict[str, str],
    apply: bool,
    confirm_ref: str | None,
    http_post: HttpPost = default_http_post,
) -> int:
    url = (env.get("SUPABASE_URL") or "").rstrip("/")
    key = env.get("SUPABASE_SECRET_KEY", "")
    dsn = env.get("SUPABASE_DIRECT_CONNECTION_STRING", "")
    ref = project_ref(url)
    backup.check_key(key)
    if not dsn:
        raise RestoreError("沒有設定 SUPABASE_DIRECT_CONNECTION_STRING")
    if dsn.find(ref) == -1:
        raise RestoreError("連線字串與 SUPABASE_URL 不是同一個專案，中止")
    if apply and confirm_ref != ref:
        raise RestoreError("--confirm-ref 必須等於目標專案編號")

    tables = load_backup(directory)
    print(f"備份檢查通過：{', '.join(f'{t} {len(tables[t])}' for t in TABLE_ORDER)}")
    print(f"目標專案：{ref}（{'實際寫入' if apply else '預覽，不寫入'}）")

    with psycopg.connect(dsn, autocommit=False) as conn:
        with conn.cursor() as cur:
            not_empty = non_empty_tables(cur)
            if not_empty and apply:
                raise RestoreError("目標專案不是空的，拒絕還原：" + "、".join(not_empty))
            if not_empty:
                print("注意：目標不是空的（" + "、".join(not_empty) + "），實際寫入時會被拒絕。")
            cur.execute("select lower(email), id::text from public.profiles")
            target_by_email = {e: i for e, i in cur.fetchall()}
        conn.rollback()

        plan = plan_users(tables["profiles"], target_by_email)
        print(
            f"帳號：沿用目標既有 {len(plan['matched'])}、需建立登入身分 {len(plan['to_create'])}、已移除（原 id 還原）{len(plan['removed'])}"
        )
        if not apply:
            print("預覽結束，沒有寫入任何東西。")
            return 0

        mapping = dict(plan["matched"])
        created_ids: set[str] = set()
        for p in plan["to_create"]:
            new_id = create_login(url, key, p, http_post)
            mapping[p["id"]] = new_id
            created_ids.add(new_id)
        print(f"已建立登入身分 {len(created_ids)} 個（隨機密碼，需要管理者重設後才能登入）")

        remapped = {t: [remap(r, mapping) for r in rows] for t, rows in tables.items()}
        with conn.cursor() as cur:
            try:
                apply_restore(cur, remapped, created_ids, set(plan["matched"].values()))
                conn.commit()
            except Exception:
                conn.rollback()
                raise
        print("資料已寫入並提交，開始比對。")
        with conn.cursor() as cur:
            problems = verify(cur, remapped, set(plan["matched"].values()))
        conn.rollback()
    if problems:
        print("驗證失敗：" + "；".join(problems), file=sys.stderr)
        return 1
    print("驗證通過：逐表內容一致，外鍵沒有孤兒。")
    return 0


def main(argv: list[str]) -> int:
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("backup_dir", type=Path)
    ap.add_argument("--env-file", type=Path, required=True)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--confirm-ref")
    args = ap.parse_args(argv[1:])
    try:
        return run(args.backup_dir, parse_env_file(args.env_file), args.apply, args.confirm_ref)
    except (RestoreError, backup.BackupError) as e:
        print(f"還原失敗：{e}", file=sys.stderr)
        return 1
    except psycopg.Error as e:
        # 只印資料庫回報的類型與訊息的第一行，不印連線字串
        print(f"還原失敗（資料庫）：{type(e).__name__}: {str(e).splitlines()[0][:200] if str(e) else ''}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
