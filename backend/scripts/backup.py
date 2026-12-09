"""Supabase 資料備份腳本（只用標準函式庫）。

用法：
    python backup.py <輸出資料夾>

環境變數：
    SUPABASE_URL          專案網址
    SUPABASE_SECRET_KEY   高權限金鑰（sb_secret_… 或舊的 service_role）。繞過 RLS，只能放 private repo 的
                          Actions secrets 與維運者本機 .env，不可進前端與 public repo。

每張資料表一個 JSON 檔，另有 manifest.json（筆數與 sha256）。引用使用者的欄位保留原 UUID，
profiles.json 有 id 與 email 的對照，還原到新專案時用 email 重新對應。
備份不含密碼雜湊與登入服務內部資料。**不把資料內容印到 log**，只印表名與筆數。

這個腳本每天跑一次，同時是保活：每次都會對 Supabase 發出實際請求。
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

SCHEMA_VERSION = 1
PAGE_SIZE = 1000

# 資料表與穩定排序欄位（分頁時順序不可變動）
TABLES: list[tuple[str, str]] = [
    ("profiles", "id"),
    ("projects", "id"),
    ("project_members", "project_id,user_id"),
    ("categories", "id"),
    ("tags", "id"),
    ("events", "id"),
    ("event_tags", "event_id,tag_id"),
    ("event_revisions", "id"),
    ("audit_log", "id"),
]

HttpGet = Callable[[str, dict[str, str]], tuple[int, bytes]]


class BackupError(Exception):
    """備份失敗。訊息不含金鑰與資料內容。"""


def default_http_get(url: str, headers: dict[str, str]) -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def check_key(key: str) -> None:
    """拒絕明顯不是高權限金鑰的值。

    用公開金鑰讀資料時，RLS 會讓結果是空的而不是報錯，備份看起來成功但其實是空的。
    """
    if not key:
        raise BackupError("沒有設定 SUPABASE_SECRET_KEY")
    if key.startswith("sb_publishable_"):
        raise BackupError("SUPABASE_SECRET_KEY 是公開金鑰（publishable），不能用來備份")
    parts = key.split(".")
    if len(parts) == 3:  # 舊式 JWT 金鑰：檢查 role
        try:
            payload = parts[1] + "=" * (-len(parts[1]) % 4)
            role = json.loads(base64.urlsafe_b64decode(payload)).get("role")
        except Exception:
            raise BackupError("SUPABASE_SECRET_KEY 格式無法辨識")
        if role != "service_role":
            raise BackupError("SUPABASE_SECRET_KEY 不是 service_role 金鑰")


def fetch_table(base_url: str, key: str, table: str, order: str, http_get: HttpGet) -> list[dict]:
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json"}
    rows: list[dict] = []
    offset = 0
    while True:
        url = f"{base_url}/rest/v1/{table}?select=*&order={order}&limit={PAGE_SIZE}&offset={offset}"
        status, body = http_get(url, headers)
        if status != 200:
            detail = ""
            try:
                detail = str(json.loads(body).get("message", ""))[:120]
            except Exception:
                pass
            raise BackupError(f"讀取 {table} 失敗：HTTP {status} {detail}".strip())
        page = json.loads(body)
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows
        offset += PAGE_SIZE


def dump(rows: list[dict]) -> bytes:
    return (json.dumps(rows, ensure_ascii=False, sort_keys=True, indent=1) + "\n").encode("utf-8")


def run_backup(
    base_url: str,
    key: str,
    out_dir: Path,
    http_get: HttpGet = default_http_get,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> dict:
    """抓完所有資料表才寫檔；任何一張失敗就不寫任何東西，避免留下不完整的備份。"""
    check_key(key)
    base_url = base_url.rstrip("/")
    if not base_url.startswith("https://"):
        raise BackupError("SUPABASE_URL 必須是 https:// 開頭")

    blobs: dict[str, bytes] = {}
    counts: dict[str, int] = {}
    for table, order in TABLES:
        rows = fetch_table(base_url, key, table, order, http_get)
        blobs[table] = dump(rows)
        counts[table] = len(rows)
        log(f"{table}: {len(rows)} 列")

    if counts["profiles"] == 0:
        raise BackupError("profiles 是空的：金鑰可能不對（RLS 會讓一般金鑰讀到空結果），不寫入備份")

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "exported_at": (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "tables": {
            t: {"rows": counts[t], "sha256": hashlib.sha256(blobs[t]).hexdigest()} for t, _ in TABLES
        },
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    for table, data in blobs.items():
        (out_dir / f"{table}.json").write_bytes(data)
    (out_dir / "manifest.json").write_bytes(dump_manifest(manifest))
    return manifest


def dump_manifest(manifest: dict) -> bytes:
    return (json.dumps(manifest, ensure_ascii=False, sort_keys=True, indent=1) + "\n").encode("utf-8")


def main(argv: list[str]) -> int:
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8")
    if len(argv) != 2:
        print("用法：python backup.py <輸出資料夾>", file=sys.stderr)
        return 2
    try:
        run_backup(
            os.environ.get("SUPABASE_URL", ""),
            os.environ.get("SUPABASE_SECRET_KEY", ""),
            Path(argv[1]),
        )
    except BackupError as e:
        print(f"備份失敗：{e}", file=sys.stderr)
        return 1
    print("備份完成")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
