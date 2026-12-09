// docs/permissions_and_audit.md「必要的測試」8 條，加上其他資料庫端規則。
// 在真實資料庫上以各身分執行，不經過前端。命令與結果記在 docs/project_rules.md。
//
// 錯誤碼：42501 = 沒有權限（欄位或資料表）；PB403 forbidden、PB404 not_found、
// PB409 version_conflict 或 last_admin、PB422 validation（見 helpers 與遷移檔 02）。

import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, connect, createEvent, createWorld, fails, owner, updateEvent, type World } from './helpers';

let c: pg.Client;
let w: World;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query('begin');
  w = await createWorld(c);
});
afterEach(async () => {
  await c.query('rollback');
});

const count = async (who: string, table: string): Promise<number> => {
  const r = await as(c, who, () => c.query<{ n: string }>(`select count(*) as n from public.${table}`));
  return Number(r.rows[0]!.n);
};

describe('1. 訪客與待核准讀不到任何事件', () => {
  it('訪客對每張表都沒有權限', async () => {
    for (const table of ['profiles', 'projects', 'project_members', 'categories', 'tags', 'events', 'event_tags', 'event_revisions', 'audit_log']) {
      const f = await fails(as(c, 'anon', () => c.query(`select * from public.${table}`)));
      expect(f.code, table).toBe('42501');
    }
  });

  it('訪客不能呼叫函式', async () => {
    const f = await fails(
      as(c, 'anon', () => c.query(`select public.create_event($1::uuid, '2020-01-02'::date, 'x', '', '', null, null, '{}'::text[], null::date, 'done', 'closed', '[]'::jsonb)`, [w.project])),
    );
    expect(f.code).toBe('42501');
  });

  it('待核准即使是 project 成員也讀不到事件、tag、類別、修改紀錄、project', async () => {
    const ev = await createEvent(c, w.alice, w.project, { tags: ['frontend'] });
    for (const table of ['events', 'event_tags', 'event_revisions', 'tags', 'categories', 'projects', 'project_members']) {
      expect(await count(w.pending, table), table).toBe(0);
    }
    const r = await as(c, w.pending, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(r.rowCount).toBe(0);
  });

  it('待核准不能新增事件、不能看成員名單、不能讀稽核紀錄', async () => {
    expect((await fails(createEvent(c, w.pending, w.project))).code).toBe('PB403');
    const f = await fails(as(c, w.pending, () => c.query(`select * from public.list_project_members($1)`, [w.project])));
    expect(f.code).toBe('PB403');
    expect(await count(w.pending, 'audit_log')).toBe(0);
  });

  it('待核准只讀得到自己的 profile，且可以改自己的 display_name', async () => {
    const r = await as(c, w.pending, () => c.query<{ id: string }>(`select id from public.profiles`));
    expect(r.rows.map((row) => row.id)).toEqual([w.pending]);
    const u = await as(c, w.pending, () => c.query(`update public.profiles set display_name = '新名字' where id = $1`, [w.pending]));
    expect(u.rowCount).toBe(1);
  });
});

describe('2. 成員讀得到別人的事件，改不了別人的事件', () => {
  it('成員 bob 讀得到 alice 的事件（含 tag 與修改紀錄）', async () => {
    const ev = await createEvent(c, w.alice, w.project, { tags: ['frontend'] });
    const events = await as(c, w.bob, () => c.query(`select id from public.events where id = $1`, [ev.id]));
    expect(events.rowCount).toBe(1);
    const tags = await as(c, w.bob, () => c.query(`select * from public.event_tags where event_id = $1`, [ev.id]));
    expect(tags.rowCount).toBe(1);
    const revisions = await as(c, w.bob, () => c.query(`select * from public.event_revisions where event_id = $1`, [ev.id]));
    expect(revisions.rowCount).toBe(1);
  });

  it('成員 bob 用函式改、刪、還原 alice 的事件都被拒絕，內容不變', async () => {
    const ev = await createEvent(c, w.alice, w.project, { what: '原本' });
    expect((await fails(updateEvent(c, w.bob, ev.id, ev.revision, { what: '被改' }))).code).toBe('PB403');
    const del = await fails(as(c, w.bob, () => c.query(`select public.delete_event($1::uuid, $2::int)`, [ev.id, ev.revision])));
    expect(del.code).toBe('PB403');
    const res = await fails(as(c, w.bob, () => c.query(`select public.restore_event($1::uuid, $2::int)`, [ev.id, ev.revision])));
    expect(res.code).toBe('PB403');
    const after = await c.query<{ what: string; revision: number; deleted_at: string | null }>(`select what, revision, deleted_at from public.events where id = $1`, [ev.id]);
    expect(after.rows[0]).toMatchObject({ what: '原本', revision: 1, deleted_at: null });
  });

  it('成員直接對 events 寫入（新增、修改、刪除）沒有權限', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    expect((await fails(as(c, w.alice, () => c.query(`update public.events set what = 'x' where id = $1`, [ev.id])))).code).toBe('42501');
    expect((await fails(as(c, w.alice, () => c.query(`delete from public.events where id = $1`, [ev.id])))).code).toBe('42501');
    const ins = await fails(
      as(c, w.alice, () => c.query(`insert into public.events (project_id, user_id, event_date, what) values ($1, $2, '2020-01-02', 'x')`, [w.project, w.alice])),
    );
    expect(ins.code).toBe('42501');
  });

  it('不是 project 成員讀不到該 project 的事件，也不能在那裡新增或匯入', async () => {
    const ev = await createEvent(c, w.alice, w.otherProject);
    const r = await as(c, w.bob, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(r.rowCount).toBe(0);
    expect((await fails(createEvent(c, w.bob, w.otherProject))).code).toBe('PB403');
    const imp = await fails(as(c, w.bob, () => c.query(`select public.import_events($1::uuid, '[]'::jsonb)`, [w.otherProject])));
    expect(imp.code).toBe('PB403');
    expect((await fails(updateEvent(c, w.bob, ev.id, ev.revision))).code).toBe('PB404');
  });

  it('別人已刪除的事件對其他人不存在，自己的看得到', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    await as(c, w.alice, () => c.query(`select public.delete_event($1::uuid, $2::int)`, [ev.id, ev.revision]));
    const bob = await as(c, w.bob, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(bob.rowCount).toBe(0);
    const bobRevisions = await as(c, w.bob, () => c.query(`select * from public.event_revisions where event_id = $1`, [ev.id]));
    expect(bobRevisions.rowCount).toBe(0);
    const own = await as(c, w.alice, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(own.rowCount).toBe(1);
    // 管理者也看不到別人已刪除的事件
    const admin = await as(c, w.admin, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(admin.rowCount).toBe(0);
    expect((await fails(updateEvent(c, w.bob, ev.id, 2))).code).toBe('PB404');
  });

  it('成員只看得到 display_name：不能直接讀別人的 profile', async () => {
    const r = await as(c, w.alice, () => c.query<{ id: string }>(`select id from public.profiles`));
    expect(r.rows.map((row) => row.id)).toEqual([w.alice]);
    const members = await as(c, w.alice, () => c.query<{ id: string; display_name: string }>(`select * from public.list_project_members($1)`, [w.project]));
    const ids = members.rows.map((m) => m.id).sort();
    // 已核准且同 project：admin、admin2、alice、bob（pending、disabled 不列）
    expect(ids).toEqual([w.admin, w.admin2, w.alice, w.bob].sort());
    expect(Object.keys(members.rows[0]!).sort()).toEqual(['display_name', 'id', 'is_lead', 'is_removed']);
  });
});

describe('3. 管理者也改不了別人的事件', () => {
  it('管理者用函式改、刪別人的事件被拒絕', async () => {
    const ev = await createEvent(c, w.alice, w.project, { what: '原本' });
    expect((await fails(updateEvent(c, w.admin, ev.id, ev.revision, { what: '被改' }))).code).toBe('PB403');
    const del = await fails(as(c, w.admin, () => c.query(`select public.delete_event($1::uuid, $2::int)`, [ev.id, ev.revision])));
    expect(del.code).toBe('PB403');
    const after = await c.query<{ what: string; revision: number }>(`select what, revision from public.events where id = $1`, [ev.id]);
    expect(after.rows[0]).toMatchObject({ what: '原本', revision: 1 });
  });

  it('管理者直接寫 events 沒有權限；對自己的事件與成員相同', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    expect((await fails(as(c, w.admin, () => c.query(`update public.events set what = 'x' where id = $1`, [ev.id])))).code).toBe('42501');
    const mine = await createEvent(c, w.admin, w.project, { what: '管理者自己的' });
    const changed = await updateEvent(c, w.admin, mine.id, mine.revision, { what: '管理者改自己的' });
    expect(changed.revision).toBe(2);
  });

  it('管理者不是 project 成員就看不到該 project 的事件', async () => {
    const ev = await createEvent(c, w.alice, w.otherProject);
    const r = await as(c, w.admin, () => c.query(`select * from public.events where id = $1`, [ev.id]));
    expect(r.rowCount).toBe(0);
  });
});

describe('4. 成員無法提權', () => {
  it('不能把自己的 role 改成 admin，也不能改 status', async () => {
    const role = await fails(as(c, w.alice, () => c.query(`update public.profiles set role = 'admin' where id = $1`, [w.alice])));
    expect(role.code).toBe('42501');
    const status = await fails(as(c, w.pending, () => c.query(`update public.profiles set status = 'approved' where id = $1`, [w.pending])));
    expect(status.code).toBe('42501');
    const email = await fails(as(c, w.alice, () => c.query(`update public.profiles set email = 'x@example.test' where id = $1`, [w.alice])));
    expect(email.code).toBe('42501');
    const row = await c.query<{ role: string; status: string }>(`select role, status from public.profiles where id = $1`, [w.alice]);
    expect(row.rows[0]).toEqual({ role: 'member', status: 'approved' });
  });

  it('不能直接新增 profile，也不能呼叫管理者函式', async () => {
    const ins = await fails(
      as(c, w.alice, () => c.query(`insert into public.profiles (id, email, display_name, role, status) values (gen_random_uuid(), 'a@example.test', 'a', 'admin', 'approved')`)),
    );
    expect(ins.code).toBe('42501');
    const approve = await fails(as(c, w.alice, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.pending])));
    expect(approve.code).toBe('PB403');
    const role = await fails(as(c, w.alice, () => c.query(`select public.admin_set_role($1::uuid, 'admin')`, [w.alice])));
    expect(role.code).toBe('PB403');
    const pend = await fails(as(c, w.pending, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.pending])));
    expect(pend.code).toBe('PB403');
  });

  it('固定類別只有該 project 的成員能改；其他 project 的成員與管理者（非成員）都不行', async () => {
    // 成員（bob 在 project、不在 otherProject）可新增與改自己 project 的類別
    await as(c, w.bob, () => c.query(`insert into public.categories (project_id, name, color) values ($1, $2, '#000000')`, [w.project, `c-${Date.now()}`]));
    const own = await as(c, w.bob, () => c.query(`update public.categories set name = $2 where id = $1`, [w.category, `renamed-${Date.now()}`]));
    expect(own.rowCount).toBe(1);
    // 不是成員：新增被 RLS 擋下、更新影響 0 列
    const ins = await fails(as(c, w.bob, () => c.query(`insert into public.categories (project_id, name, color) values ($1, 'x', '#000000')`, [w.otherProject])));
    expect(ins.code).toBe('42501');
    const upd = await as(c, w.bob, () => c.query(`update public.categories set name = 'hacked' where id = $1`, [w.otherCategory]));
    expect(upd.rowCount).toBe(0);
    // 管理者不是 otherProject 的成員，也不能改
    const adminIns = await fails(as(c, w.admin, () => c.query(`insert into public.categories (project_id, name, color) values ($1, 'x', '#000000')`, [w.otherProject])));
    expect(adminIns.code).toBe('42501');
    const adminUpd = await as(c, w.admin, () => c.query(`update public.categories set name = 'hacked' where id = $1`, [w.otherCategory]));
    expect(adminUpd.rowCount).toBe(0);
  });

  it('類別只讀得到自己所屬 project 的；project_id 不能事後改', async () => {
    const mine = await as(c, w.bob, () => c.query<{ id: string }>(`select id from public.categories`));
    expect(mine.rows.map((r) => r.id)).not.toContain(w.otherCategory);
    expect(mine.rows.map((r) => r.id)).toContain(w.category);
    const move = await fails(as(c, w.bob, () => c.query(`update public.categories set project_id = $2 where id = $1`, [w.category, w.otherProject])));
    expect(move.code).toBe('42501');
  });

  it('同一個 project 內類別名稱不分大小寫不能重複，不同 project 可以同名', async () => {
    const name = (await c.query<{ name: string }>(`select name from public.categories where id = $1`, [w.category])).rows[0]!.name;
    const dup = await fails(as(c, w.bob, () => c.query(`insert into public.categories (project_id, name, color) values ($1, $2, '#000000')`, [w.project, name.toUpperCase()])));
    expect(dup.code).toBe('23505');
    await as(c, w.alice, () => c.query(`insert into public.categories (project_id, name, color) values ($1, $2, '#000000')`, [w.otherProject, name]));
  });

  it('類別的新增與修改寫入稽核，記錄 project 與是誰做的', async () => {
    const r = await as(c, w.bob, () => c.query<{ id: string }>(`insert into public.categories (project_id, name, color) values ($1, $2, '#000000') returning id`, [w.project, `c-${Date.now()}`]));
    await as(c, w.bob, () => c.query(`update public.categories set is_active = false where id = $1`, [r.rows[0]!.id]));
    const audit = await c.query<{ actor_id: string; action: string; detail: { project_id: string; is_active: boolean } }>(
      `select actor_id, action, detail from public.audit_log where target_type = 'category' and target_id = $1 order by id`,
      [r.rows[0]!.id],
    );
    expect(audit.rows.map((a) => [a.actor_id, a.action, a.detail.project_id, a.detail.is_active])).toEqual([
      [w.bob, 'category.create', w.project, true],
      [w.bob, 'category.update', w.project, false],
    ]);
  });

  it('管理者核准、改角色可用，且不能對自己動手', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.pending]));
    const row = await c.query<{ status: string; approved_by: string }>(`select status, approved_by from public.profiles where id = $1`, [w.pending]);
    expect(row.rows[0]).toEqual({ status: 'approved', approved_by: w.admin });
    await as(c, w.admin, () => c.query(`select public.admin_set_role($1::uuid, 'admin')`, [w.pending]));
    const self = await fails(as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'disabled')`, [w.admin])));
    expect(self.code).toBe('PB403');
    const selfRole = await fails(as(c, w.admin, () => c.query(`select public.admin_set_role($1::uuid, 'member')`, [w.admin])));
    expect(selfRole.code).toBe('PB403');
  });
});

describe('4b. 管理者建立帳號的資料庫檢查點（Edge Function create-user 會呼叫）', () => {
  it('只有已核准的管理者通過建立前的檢查；成員、待核准、已停用、訪客都不行', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_assert_can_create_account()`));
    for (const who of [w.alice, w.pending, w.disabled]) {
      const f = await fails(as(c, who, () => c.query(`select public.admin_assert_can_create_account()`)));
      expect(f.code).toBe('PB403');
    }
    const anon = await fails(as(c, 'anon', () => c.query(`select public.admin_assert_can_create_account()`)));
    expect(anon.code).toBe('42501');
  });

  it('管理者能把剛建立的待核准帳號設為已核准，並留下 account.create 與 account.approve 稽核', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_finalize_created_account($1::uuid)`, [w.pending]));
    const row = await c.query<{ status: string; approved_by: string }>(`select status, approved_by from public.profiles where id = $1`, [w.pending]);
    expect(row.rows[0]).toEqual({ status: 'approved', approved_by: w.admin });
    const audit = await c.query<{ action: string; actor_id: string }>(
      `select action, actor_id from public.audit_log where target_id = $1 and action in ('account.create', 'account.approve') order by action`,
      [w.pending],
    );
    expect(audit.rows).toEqual([
      { action: 'account.approve', actor_id: w.admin },
      { action: 'account.create', actor_id: w.admin },
    ]);
  });

  it('成員、待核准、已停用、訪客不能呼叫', async () => {
    for (const who of [w.alice, w.pending, w.disabled]) {
      const f = await fails(as(c, who, () => c.query(`select public.admin_finalize_created_account($1::uuid)`, [w.pending])));
      expect(f.code).toBe('PB403');
    }
    const anon = await fails(as(c, 'anon', () => c.query(`select public.admin_finalize_created_account($1::uuid)`, [w.pending])));
    expect(anon.code).toBe('42501');
    const row = await c.query<{ status: string }>(`select status from public.profiles where id = $1`, [w.pending]);
    expect(row.rows[0]!.status).toBe('pending');
  });

  it('不能拿來核准舊的待核准帳號、已核准的帳號，也找不到不存在的帳號', async () => {
    await c.query(`update public.profiles set created_at = now() - interval '1 hour' where id = $1`, [w.pending]);
    const old = await fails(as(c, w.admin, () => c.query(`select public.admin_finalize_created_account($1::uuid)`, [w.pending])));
    expect(old.code).toBe('PB422');
    const approved = await fails(as(c, w.admin, () => c.query(`select public.admin_finalize_created_account($1::uuid)`, [w.alice])));
    expect(approved.code).toBe('PB422');
    const missing = await fails(as(c, w.admin, () => c.query(`select public.admin_finalize_created_account(gen_random_uuid())`)));
    expect(missing.code).toBe('PB404');
  });
});

describe('4c. 管理者重設密碼的資料庫檢查點（Edge Function reset-password 會呼叫）', () => {
  it('管理者對別人通過檢查；成員、待核准、已停用、訪客都不行', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.alice]));
    // 待核准與已停用的人也可以是對象（忘記密碼的人可能是任何狀態）
    await as(c, w.admin, () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.pending]));
    await as(c, w.admin, () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.disabled]));
    for (const who of [w.alice, w.pending, w.disabled]) {
      const f = await fails(as(c, who, () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.bob])));
      expect(f.code).toBe('PB403');
    }
    const anon = await fails(as(c, 'anon', () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.bob])));
    expect(anon.code).toBe('42501');
  });

  it('管理者不能對自己用，也找不到不存在的帳號', async () => {
    const self = await fails(as(c, w.admin, () => c.query(`select public.admin_assert_can_reset_password($1::uuid)`, [w.admin])));
    expect(self.code).toBe('PB403');
    const missing = await fails(as(c, w.admin, () => c.query(`select public.admin_assert_can_reset_password(gen_random_uuid())`)));
    expect(missing.code).toBe('PB404');
  });

  it('寫入稽核紀錄 account.password_reset，且內容不含密碼', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_record_password_reset($1::uuid)`, [w.alice]));
    const audit = await c.query<{ action: string; actor_id: string; detail: unknown }>(
      `select action, actor_id, detail from public.audit_log where target_id = $1 and action = 'account.password_reset'`,
      [w.alice],
    );
    expect(audit.rows).toEqual([{ action: 'account.password_reset', actor_id: w.admin, detail: {} }]);
  });

  it('成員、待核准、已停用、訪客不能寫稽核紀錄；對自己也不行', async () => {
    for (const who of [w.alice, w.pending, w.disabled]) {
      const f = await fails(as(c, who, () => c.query(`select public.admin_record_password_reset($1::uuid)`, [w.bob])));
      expect(f.code).toBe('PB403');
    }
    const anon = await fails(as(c, 'anon', () => c.query(`select public.admin_record_password_reset($1::uuid)`, [w.bob])));
    expect(anon.code).toBe('42501');
    const self = await fails(as(c, w.admin, () => c.query(`select public.admin_record_password_reset($1::uuid)`, [w.admin])));
    expect(self.code).toBe('PB403');
    // 只數這個測試的對象：測試資料庫裡可能已有真實操作留下的重設紀錄。
    const n = await c.query<{ n: string }>(
      `select count(*) as n from public.audit_log where action = 'account.password_reset' and target_id = any ($1::text[])`,
      [[w.bob, w.admin]],
    );
    expect(Number(n.rows[0]!.n)).toBe(0);
  });
});

describe('5. 已停用的人什麼都讀不到、寫不進去', () => {
  it('讀不到事件、tag、類別、project，連自己的 profile 都讀不到', async () => {
    await createEvent(c, w.alice, w.project, { tags: ['t'] });
    for (const table of ['events', 'event_tags', 'event_revisions', 'tags', 'categories', 'projects', 'project_members', 'profiles', 'audit_log']) {
      expect(await count(w.disabled, table), table).toBe(0);
    }
  });

  it('寫不進去：新增、匯入、改自己的名字、成員名單都被擋', async () => {
    expect((await fails(createEvent(c, w.disabled, w.project))).code).toBe('PB403');
    const imp = await fails(as(c, w.disabled, () => c.query(`select public.import_events($1::uuid, '[]'::jsonb)`, [w.project])));
    expect(imp.code).toBe('PB403');
    const list = await fails(as(c, w.disabled, () => c.query(`select * from public.list_project_members($1)`, [w.project])));
    expect(list.code).toBe('PB403');
    const name = await as(c, w.disabled, () => c.query(`update public.profiles set display_name = 'x' where id = $1`, [w.disabled]));
    expect(name.rowCount).toBe(0);
    const tag = await fails(as(c, w.disabled, () => c.query(`select public.create_tag($1::uuid, 'x')`, [w.project])));
    expect(tag.code).toBe('PB403');
  });

  it('停用前的事件仍在，別人讀得到；停用後原本能改的事件改不了', async () => {
    const ev = await createEvent(c, w.disabled, w.project).catch(() => null);
    expect(ev).toBeNull();
    // 先建立再停用：用 bob 建立事件，停用 bob 後他改不了
    const mine = await createEvent(c, w.bob, w.project);
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'disabled')`, [w.bob]));
    expect((await fails(updateEvent(c, w.bob, mine.id, mine.revision, { what: '停用後' }))).code).toBe('PB403');
    const seen = await as(c, w.alice, () => c.query(`select * from public.events where id = $1`, [mine.id]));
    expect(seen.rowCount).toBe(1);
  });
});

describe('6. 修改與刪除都產生 event_revisions 與 audit_log，且這兩張表改不動', () => {
  it('新增、修改、刪除、還原各一版，tag 變動也算一版，內容沒變不算', async () => {
    const created = await createEvent(c, w.alice, w.project, { what: 'v1', tags: ['a'] });
    expect(created.revision).toBe(1);

    const same = await updateEvent(c, w.alice, created.id, 1, { what: 'v1', tags: ['a'] });
    expect(same.revision).toBe(1);

    const tagOnly = await updateEvent(c, w.alice, created.id, 1, { what: 'v1', tags: ['a', 'b'] });
    expect(tagOnly.revision).toBe(2);

    const edited = await updateEvent(c, w.alice, created.id, 2, { what: 'v3', tags: ['a', 'b'] });
    expect(edited.revision).toBe(3);

    const deleted = await as(c, w.alice, () => c.query<{ e: { revision: number; deleted_at: string | null } }>(`select public.delete_event($1::uuid, 3) as e`, [created.id]));
    expect(deleted.rows[0]!.e.revision).toBe(4);
    expect(deleted.rows[0]!.e.deleted_at).not.toBeNull();

    const restored = await as(c, w.alice, () => c.query<{ e: { revision: number; deleted_at: string | null } }>(`select public.restore_event($1::uuid, 4) as e`, [created.id]));
    expect(restored.rows[0]!.e.revision).toBe(5);
    expect(restored.rows[0]!.e.deleted_at).toBeNull();

    const revs = await c.query<{ revision: number; change_type: string; changed_by: string; snapshot: { what: string; tags: string[] } }>(
      `select revision, change_type, changed_by, snapshot from public.event_revisions where event_id = $1 order by revision`,
      [created.id],
    );
    expect(revs.rows.map((r) => [r.revision, r.change_type])).toEqual([
      [1, 'create'], [2, 'update'], [3, 'update'], [4, 'delete'], [5, 'restore'],
    ]);
    expect(revs.rows.every((r) => r.changed_by === w.alice)).toBe(true);
    expect(revs.rows[0]!.snapshot).toMatchObject({ what: 'v1', tags: ['a'] });
    expect(revs.rows[1]!.snapshot).toMatchObject({ what: 'v1', tags: ['a', 'b'] });
    expect(revs.rows[2]!.snapshot).toMatchObject({ what: 'v3' });

    const audit = await as(c, w.admin, () =>
      c.query<{ action: string; actor_id: string }>(`select action, actor_id from public.audit_log where target_type = 'event' and target_id = $1 order by id`, [created.id]),
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['event.create', 'event.update', 'event.update', 'event.delete', 'event.restore']);
    expect(audit.rows.every((r) => r.actor_id === w.alice)).toBe(true);
  });

  it('稽核紀錄不含事件內文與 email', async () => {
    const ev = await createEvent(c, w.alice, w.project, { what: '機密內文XYZ', result: '機密成果', motivation: '機密動機' });
    const rows = await c.query<{ detail: unknown }>(`select detail from public.audit_log where target_id = $1`, [ev.id]);
    const text = JSON.stringify(rows.rows);
    expect(text).not.toContain('機密');
    expect(text).not.toContain('@');
  });

  it('只有管理者讀得到 audit_log，成員讀到 0 列', async () => {
    await createEvent(c, w.alice, w.project);
    expect(await count(w.admin, 'audit_log')).toBeGreaterThan(0);
    expect(await count(w.alice, 'audit_log')).toBe(0);
  });

  it('event_revisions 與 audit_log 沒有人能修改、刪除、清空（含資料表擁有者）', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    // 一般使用者與管理者：沒有權限
    for (const who of [w.alice, w.admin]) {
      expect((await fails(as(c, who, () => c.query(`update public.event_revisions set revision = 99 where event_id = $1`, [ev.id])))).code).toBe('42501');
      expect((await fails(as(c, who, () => c.query(`delete from public.event_revisions where event_id = $1`, [ev.id])))).code).toBe('42501');
      expect((await fails(as(c, who, () => c.query(`update public.audit_log set action = 'x'`)))).code).toBe('42501');
      expect((await fails(as(c, who, () => c.query(`delete from public.audit_log`)))).code).toBe('42501');
      expect((await fails(as(c, who, () => c.query(`insert into public.audit_log (action, target_type) values ('x', 'y')`)))).code).toBe('42501');
    }
    // 資料表擁有者（維運者的 SQL）：觸發器擋下
    expect((await fails(owner(c, `update public.event_revisions set revision = 99 where event_id = $1`, [ev.id]))).code).toBe('PB403');
    expect((await fails(owner(c, `delete from public.event_revisions where event_id = $1`, [ev.id]))).code).toBe('PB403');
    expect((await fails(owner(c, `truncate public.event_revisions`))).code).toBe('PB403');
    expect((await fails(owner(c, `update public.audit_log set action = 'x'`))).code).toBe('PB403');
    expect((await fails(owner(c, `delete from public.audit_log`))).code).toBe('PB403');
    expect((await fails(owner(c, `truncate public.audit_log`))).code).toBe('PB403');
    // 事件也不能真正刪除
    expect((await fails(owner(c, `delete from public.events where id = $1`, [ev.id]))).code).toBe('PB403');
  });

  it('帳號管理操作寫入 audit_log，且不含 email', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.pending]));
    await as(c, w.admin, () => c.query(`select public.admin_set_role($1::uuid, 'admin')`, [w.pending]));
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'disabled')`, [w.pending]));
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.pending]));
    const rows = await as(c, w.admin, () =>
      c.query<{ action: string; actor_id: string; detail: unknown }>(`select action, actor_id, detail from public.audit_log where target_type = 'profile' and target_id = $1 order by id`, [w.pending]),
    );
    expect(rows.rows.map((r) => r.action)).toEqual(['account.approve', 'account.role_change', 'account.disable', 'account.enable']);
    expect(rows.rows.every((r) => r.actor_id === w.admin)).toBe(true);
    expect(JSON.stringify(rows.rows)).not.toContain('@');
  });
});

describe('7. tag 在 project 內共用，不能跨 project', () => {
  const callTag = (who: string, text: string, params: unknown[]) => as(c, who, () => c.query<{ r: Record<string, unknown> }>(text, params));

  it('同一 project 的成員用到同名 tag（不分大小寫）是同一個 tag；不同 project 各自獨立', async () => {
    const a = await createEvent(c, w.alice, w.project, { tags: ['shared'] });
    const b = await createEvent(c, w.bob, w.project, { tags: ['SHARED'] });
    expect(a.tag_ids[0]).toBe(b.tag_ids[0]);
    const other = await createEvent(c, w.alice, w.otherProject, { tags: ['shared'] });
    expect(other.tag_ids[0]).not.toBe(a.tag_ids[0]);
    const created = await c.query<{ created_by: string }>(`select created_by from public.tags where id = $1`, [a.tag_ids[0]]);
    expect(created.rows[0]!.created_by).toBe(w.alice);
  });

  it('把別的 project 的 tag 掛到事件上，資料庫約束拒絕', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    const foreign = (await c.query<{ id: string }>(`insert into public.tags (project_id, created_by, name) values ($1, $2, 'foreign') returning id`, [w.otherProject, w.alice])).rows[0]!.id;
    const wrongProject = await fails(owner(c, `insert into public.event_tags (event_id, tag_id, project_id) values ($1, $2, $3)`, [ev.id, foreign, w.project]));
    expect(wrongProject.code).toBe('23503');
    // 登記為別的 project：事件不屬於那個 project（外鍵延後檢查，立即檢查才看得到）
    await c.query('savepoint s7');
    await c.query(`insert into public.event_tags (event_id, tag_id, project_id) values ($1, $2, $3)`, [ev.id, foreign, w.otherProject]);
    const wrongEvent = await fails(owner(c, 'set constraints all immediate'));
    expect(wrongEvent.code).toBe('23503');
    await c.query('rollback to savepoint s7');
  });

  it('成員不能直接寫 tags 與 event_tags，只能讀自己 project 的 tag', async () => {
    const ev = await createEvent(c, w.alice, w.project, { tags: ['mine'] });
    const tagId = ev.tag_ids[0]!;
    const attempts: [string, unknown[]][] = [
      [`insert into public.event_tags (event_id, tag_id, project_id) values ($1, $2, $3)`, [ev.id, tagId, w.project]],
      [`insert into public.tags (project_id, created_by, name) values ($1, $2, 'x')`, [w.project, w.alice]],
      [`update public.tags set name = 'hijack' where id = $1`, [tagId]],
      [`delete from public.tags where id = $1`, [tagId]],
    ];
    for (const [sql, params] of attempts) {
      expect((await fails(as(c, w.alice, () => c.query(sql, params)))).code, sql).toBe('42501');
    }
    const foreign = (await c.query<{ id: string }>(`insert into public.tags (project_id, created_by, name) values ($1, $2, 'foreign') returning id`, [w.otherProject, w.alice])).rows[0]!.id;
    expect((await as(c, w.bob, () => c.query(`select 1 from public.tags where id = $1`, [tagId]))).rowCount).toBe(1);
    expect((await as(c, w.bob, () => c.query(`select 1 from public.tags where id = $1`, [foreign]))).rowCount).toBe(0);
  });

  it('任何成員可以新增、改名；改名後別人事件的 tag 跟著變，但不產生新版本，舊快照保留原名', async () => {
    const ev = await createEvent(c, w.alice, w.project, { tags: ['old-name'] });
    const tagId = ev.tag_ids[0]!;
    const renamed = await callTag(w.bob, `select public.rename_tag($1::uuid, 'new-name') as r`, [tagId]);
    expect(renamed.rows[0]!.r).toMatchObject({ id: tagId, name: 'new-name' });
    const after = await c.query<{ revision: number }>(`select revision from public.events where id = $1`, [ev.id]);
    expect(after.rows[0]!.revision).toBe(1);
    const snap = await c.query<{ snapshot: { tags: string[] } }>(`select snapshot from public.event_revisions where event_id = $1`, [ev.id]);
    expect(snap.rows[0]!.snapshot.tags).toEqual(['old-name']);
    const created = await callTag(w.bob, `select public.create_tag($1::uuid, '  fresh  ') as r`, [w.project]);
    expect(created.rows[0]!.r).toMatchObject({ name: 'fresh', project_id: w.project });
    // 已存在（不分大小寫）時回傳既有的那個，不重複建立
    const again = await callTag(w.alice, `select public.create_tag($1::uuid, 'FRESH') as r`, [w.project]);
    expect(again.rows[0]!.r).toMatchObject({ id: (created.rows[0]!.r as { id: string }).id });
    // 與別的 tag 同名（不分大小寫）不能改
    const dup = await fails(callTag(w.alice, `select public.rename_tag($1::uuid, 'FRESH')`, [tagId]));
    expect(dup.code).toBe('23505');
    const blank = await fails(callTag(w.alice, `select public.rename_tag($1::uuid, '   ')`, [tagId]));
    expect(blank).toMatchObject({ code: 'PB422', message: 'tag_invalid' });
  });

  it('刪除 tag：從 project 內所有事件移除，事件不產生新版本、修改紀錄不變', async () => {
    const a = await createEvent(c, w.alice, w.project, { tags: ['doomed', 'keep'] });
    const b = await createEvent(c, w.bob, w.project, { tags: ['doomed'] });
    const doomed = a.tag_ids.find((id) => b.tag_ids.includes(id))!;
    const r = await callTag(w.bob, `select public.delete_tag($1::uuid) as r`, [doomed]);
    expect(r.rows[0]!.r).toMatchObject({ removed_from_events: 2 });
    const left = await c.query(`select 1 from public.event_tags where event_id = any ($1::uuid[]) and tag_id = $2`, [[a.id, b.id], doomed]);
    expect(left.rowCount).toBe(0);
    expect((await c.query(`select 1 from public.tags where id = $1`, [doomed])).rowCount).toBe(0);
    const revs = await c.query<{ revision: number }>(`select revision from public.events where id = any ($1::uuid[]) order by created_at`, [[a.id, b.id]]);
    expect(revs.rows.map((x) => x.revision)).toEqual([1, 1]);
    expect((await c.query(`select 1 from public.event_revisions where event_id = any ($1::uuid[])`, [[a.id, b.id]])).rowCount).toBe(2);
    // 沒被刪的 tag 還在
    expect((await c.query(`select 1 from public.event_tags where event_id = $1`, [a.id])).rowCount).toBe(1);
  });

  it('新增、改名、刪除各寫一筆稽核紀錄，內容只有 tag 名稱', async () => {
    const created = (await callTag(w.bob, `select public.create_tag($1::uuid, 'audited') as r`, [w.project])).rows[0]!.r as { id: string };
    await callTag(w.bob, `select public.rename_tag($1::uuid, 'audited2')`, [created.id]);
    await callTag(w.bob, `select public.delete_tag($1::uuid)`, [created.id]);
    const log = await c.query<{ action: string; detail: Record<string, unknown> }>(
      `select action, detail from public.audit_log where actor_id = $1 and action like 'tag.%' order by id`, [w.bob]);
    expect(log.rows.map((x) => x.action)).toEqual(['tag.create', 'tag.rename', 'tag.delete']);
    expect(JSON.stringify(log.rows)).not.toContain('@');
    expect(log.rows[1]!.detail).toMatchObject({ old_name: 'audited', name: 'audited2' });
  });

  it('不是這個 project 的成員、未核准、已停用、未登入，都不能動這個 project 的 tag', async () => {
    const tag = (await c.query<{ id: string }>(`insert into public.tags (project_id, created_by, name) values ($1, $2, 'private') returning id`, [w.otherProject, w.alice])).rows[0]!.id;
    expect((await fails(callTag(w.bob, `select public.rename_tag($1::uuid, 'x')`, [tag]))).code).toBe('PB404');
    expect((await fails(callTag(w.bob, `select public.delete_tag($1::uuid)`, [tag]))).code).toBe('PB404');
    expect((await fails(callTag(w.bob, `select public.create_tag($1::uuid, 'x')`, [w.otherProject]))).code).toBe('PB403');
    for (const who of [w.pending, w.disabled]) {
      expect((await fails(callTag(who, `select public.create_tag($1::uuid, 'x')`, [w.project]))).code).toBe('PB403');
    }
    expect((await fails(as(c, 'anon', () => c.query(`select public.create_tag($1::uuid, 'x')`, [w.project])))).code).toBe('42501');
  });
});

describe('7b. 事件日期的「今天」由前端帶使用者本機日期', () => {
  const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const createWith = (today: string | null, date: string) =>
    as(c, w.alice, () =>
      c.query<{ e: { id: string; revision: number } }>(
        `select public.create_event($1::uuid, $2::date, 'x', '', '', null, null, '{}'::text[], null::date, 'done', 'closed', '[]'::jsonb, $3::date) as e`,
        [w.project, date, today],
      ),
    );

  it('日期不可晚於「使用者的今天」；今天比 UTC 多一天與少一天的使用者規則一致', async () => {
    await createWith(day(1), day(1)); // 今天是 UTC 明天的使用者，可填自己的今天
    expect((await fails(createWith(day(1), day(2)))).message).toBe('future_date');
    await createWith(day(-1), day(-1));
    expect((await fails(createWith(day(-1), day(0)))).message).toBe('future_date');
  });

  it('帶來的今天和 UTC 今天相差超過 1 天就拒絕；沒帶就用 UTC 今天', async () => {
    expect((await fails(createWith(day(2), day(0)))).message).toBe('invalid_today');
    expect((await fails(createWith(day(-2), day(0)))).message).toBe('invalid_today');
    await createWith(null, day(0));
    expect((await fails(createWith(null, day(1)))).message).toBe('future_date');
  });

  it('修改與匯入也依使用者的今天', async () => {
    const ev = await createWith(day(1), day(0));
    const upd = (today: string, date: string) =>
      as(c, w.alice, () =>
        c.query(`select public.update_event($1::uuid, 1, $2::date, 'x', '', '', null, null, '{}'::text[], null::date, 'done', 'closed', '[]'::jsonb, $3::date)`, [ev.rows[0]!.e.id, date, today]),
      );
    expect((await fails(upd(day(1), day(2)))).message).toBe('future_date');
    await upd(day(1), day(1));
    const imp = (today: string, date: string) =>
      as(c, w.alice, () =>
        c.query(`select public.import_events($1::uuid, $2::jsonb, $3::date)`, [
          w.project,
          JSON.stringify([{ event_date: date, what: '匯入', result: '', motivation: '', category: '', tags: [] }]),
          today,
        ]),
      );
    const f = await fails(imp(day(-1), day(0)));
    expect(f.message).toBe('import_invalid');
    expect(f.detail ?? '').toContain('future_date');
    await imp(day(1), day(1));
  });
});

describe('8. 最後一位管理者無法被停用或降級', () => {
  it('兩位管理者時可以停用其中一位，剩一位時不能再停用或降級', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'disabled')`, [w.admin2]));
    // 以資料表擁有者的身分（維運者 SQL）也擋得下來
    const disable = await fails(owner(c, `update public.profiles set status = 'disabled' where id = $1`, [w.admin]));
    expect(disable.code).toBe('PB409');
    expect(disable.message).toBe('last_admin');
    const demote = await fails(owner(c, `update public.profiles set role = 'member' where id = $1`, [w.admin]));
    expect(demote.code).toBe('PB409');
    const remove = await fails(owner(c, `delete from public.profiles where id = $1`, [w.admin]));
    expect(remove.code).toBe('PB409');
    const row = await c.query<{ role: string; status: string }>(`select role, status from public.profiles where id = $1`, [w.admin]);
    expect(row.rows[0]).toEqual({ role: 'admin', status: 'approved' });
  });

  it('降級另一位管理者後，剩下的那位也不能被降級', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_set_role($1::uuid, 'member')`, [w.admin2]));
    const f = await fails(owner(c, `update public.profiles set role = 'member' where id = $1`, [w.admin]));
    expect(f.code).toBe('PB409');
  });

  it('已停用的管理者不算數：只剩一位已核准管理者時，他不能被降級', async () => {
    await as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'disabled')`, [w.admin2]));
    const f = await fails(owner(c, `update public.profiles set role = 'member' where id = $1`, [w.admin]));
    expect(f.code).toBe('PB409');
  });
});

describe('版本衝突、欄位約束', () => {
  it('帶舊版本號修改被拒絕且不寫入', async () => {
    const ev = await createEvent(c, w.alice, w.project, { what: 'v1' });
    await updateEvent(c, w.alice, ev.id, 1, { what: 'v2' });
    const f = await fails(updateEvent(c, w.alice, ev.id, 1, { what: '舊視窗的修改' }));
    expect(f.code).toBe('PB409');
    expect(f.message).toBe('version_conflict');
    const row = await c.query<{ what: string; revision: number }>(`select what, revision from public.events where id = $1`, [ev.id]);
    expect(row.rows[0]).toEqual({ what: 'v2', revision: 2 });
    expect((await fails(as(c, w.alice, () => c.query(`select public.delete_event($1::uuid, 1)`, [ev.id])))).code).toBe('PB409');
  });

  it('已刪除的事件要先還原才能改；重複刪除被拒絕', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    await as(c, w.alice, () => c.query(`select public.delete_event($1::uuid, 1)`, [ev.id]));
    expect((await fails(updateEvent(c, w.alice, ev.id, 2))).message).toBe('event_deleted');
    expect((await fails(as(c, w.alice, () => c.query(`select public.delete_event($1::uuid, 2)`, [ev.id])))).code).toBe('PB422');
  });

  it('使用者不能指定 revision、user_id、project_id（直接寫入沒有權限，函式不接受）', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    expect(ev.revision).toBe(1);
    expect(ev.user_id).toBe(w.alice);
    // 即使是擁有者身分的 SQL，也不能改建立後不可變的欄位
    expect((await fails(owner(c, `update public.events set user_id = $2 where id = $1`, [ev.id, w.bob]))).code).toBe('PB403');
    expect((await fails(owner(c, `update public.events set project_id = $2 where id = $1`, [ev.id, w.otherProject]))).code).toBe('PB403');
    expect((await fails(owner(c, `update public.events set created_at = now() - interval '1 day' where id = $1`, [ev.id]))).code).toBe('PB403');
    // 擁有者身分直接改內文時，版本號仍由資料庫遞增，不是由寫入者決定
    await c.query(`update public.events set what = 'sql', revision = 99 where id = $1`, [ev.id]);
    const row = await c.query<{ revision: number }>(`select revision from public.events where id = $1`, [ev.id]);
    expect(row.rows[0]!.revision).toBe(2);
  });

  const invalid: [string, Parameters<typeof createEvent>[3], string][] = [
    ['做了什麼空白', { what: '   ' }, 'what_required'],
    ['做了什麼太長', { what: 'x'.repeat(2001) }, 'what_too_long'],
    ['成果太長', { result: 'x'.repeat(2001) }, 'result_too_long'],
    ['動機太長', { motivation: 'x'.repeat(2001) }, 'motivation_too_long'],
    ['未來日期', { date: '2999-01-01' }, 'future_date'],
    ['自行輸入類別只有空白', { custom: '   ' }, 'category_blank'],
    ['自行輸入類別太長', { custom: 'x'.repeat(51) }, 'category_too_long'],
    ['固定與自行輸入並存', { categoryId: '00000000-0000-0000-0000-000000000000', custom: 'x' }, 'category_conflict'],
    ['tag 空白', { tags: ['  '] }, 'tag_invalid'],
    ['tag 太長', { tags: ['x'.repeat(31)] }, 'tag_invalid'],
  ];
  it.each(invalid)('拒絕：%s', async (_name, overrides, key) => {
    const f = await fails(createEvent(c, w.alice, w.project, overrides));
    expect(f.code).toBe('PB422');
    expect(f.message).toBe(key);
  });

  it('已停用的類別不能選，但已使用的事件保持原樣', async () => {
    const f = await fails(createEvent(c, w.alice, w.project, { categoryId: w.inactiveCategory }));
    expect(f.message).toBe('category_inactive');
    const ev = await createEvent(c, w.alice, w.project, { categoryId: w.category });
    await c.query(`update public.categories set is_active = false where id = $1`, [w.category]);
    const kept = await updateEvent(c, w.alice, ev.id, 1, { categoryId: w.category, what: '改了內文但類別沿用' });
    expect(kept.category_id).toBe(w.category);
    const switched = await fails(updateEvent(c, w.alice, ev.id, 2, { categoryId: w.inactiveCategory }));
    expect(switched.message).toBe('category_inactive');
  });

  it('別的 project 的類別不能用在這個 project 的事件上', async () => {
    const created = await fails(createEvent(c, w.alice, w.project, { categoryId: w.otherCategory }));
    expect(created.code).toBe('PB422');
    expect(created.message).toBe('category_inactive');
    const ev = await createEvent(c, w.alice, w.project, { categoryId: w.category });
    const switched = await fails(updateEvent(c, w.alice, ev.id, 1, { categoryId: w.otherCategory }));
    expect(switched.message).toBe('category_inactive');
  });

  it('自行輸入的類別會去除前後空白', async () => {
    const ev = await createEvent(c, w.alice, w.project, { custom: '  設計  ' });
    expect(ev.category_custom).toBe('設計');
  });
});

describe('6. 匯入：全成功或全不變', () => {
  const row = (what: string, extra: Record<string, unknown> = {}) => ({
    event_date: '2020-01-02', what, result: '', motivation: '', category: '', tags: [], ...extra,
  });
  const importRows = (who: string, rows: unknown[], project = w.project) =>
    as(c, who, () => c.query<{ r: { created: number; skipped_duplicates: number } }>(`select public.import_events($1::uuid, $2::jsonb) as r`, [project, JSON.stringify(rows)]));
  const eventCount = async (): Promise<number> =>
    Number((await c.query<{ n: string }>(`select count(*) as n from public.events where project_id = $1`, [w.project])).rows[0]!.n);

  it('任何一列不合格就整批不寫入，回報列號與原因', async () => {
    const before = await eventCount();
    const f = await fails(importRows(w.alice, [row('好的'), row('好的 2'), row('   '), row('也好', { event_date: '2999-01-01' })]));
    expect(f.code).toBe('PB422');
    expect(f.message).toBe('import_invalid');
    expect(await eventCount()).toBe(before);
    const errors = await c.query(`select 1`); // 連線仍可用
    expect(errors.rowCount).toBe(1);
  });

  it('錯誤明細包含列號與原因', async () => {
    let detail = '';
    try {
      await importRows(w.alice, [row('好的'), row('   '), row('x', { event_date: '2999-01-01' })]);
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(JSON.parse(detail)).toEqual([
      { row: 2, message: 'what_required' },
      { row: 3, message: 'future_date' },
    ]);
  });

  it('檔案裡有別的欄位（例如 user_id）整批拒絕', async () => {
    const f = await fails(importRows(w.alice, [row('好的'), row('別人的', { user_id: w.bob })]));
    expect(f.message).toBe('import_invalid');
    expect(await eventCount()).toBe(0);
  });

  it('成功時只建立匯入者本人的事件，每筆有 create 修改紀錄，稽核只有一筆 event.import', async () => {
    const r = await importRows(w.alice, [row('一', { tags: ['t1', 'T1', 't2'], category: '' }), row('二', { category: '自訂類別' })]);
    expect(r.rows[0]!.r).toEqual({ created: 2, skipped_duplicates: 0 });
    const events = await c.query<{ user_id: string; revision: number; category_custom: string | null }>(
      `select user_id, revision, category_custom from public.events where project_id = $1 order by what`,
      [w.project],
    );
    expect(events.rows.map((e) => e.user_id)).toEqual([w.alice, w.alice]);
    expect(events.rows[1]!.category_custom).toBe('自訂類別');
    const revs = await c.query(`select 1 from public.event_revisions r join public.events e on e.id = r.event_id where e.project_id = $1 and r.change_type = 'create'`, [w.project]);
    expect(revs.rowCount).toBe(2);
    const audit = await c.query<{ action: string; detail: { created: number; skipped_duplicates: number } }>(
      `select action, detail from public.audit_log where actor_id = $1 and action like 'event.%'`,
      [w.alice],
    );
    expect(audit.rows).toEqual([{ action: 'event.import', detail: { created: 2, skipped_duplicates: 0 } }]);
    // 'T1' 與 't1' 是同一個 tag
    const tags = await c.query(`select 1 from public.tags where project_id = $1`, [w.project]);
    expect(tags.rowCount).toBe(2);
  });

  it('名稱符合固定類別就對應過去', async () => {
    const name = (await c.query<{ name: string }>(`select name from public.categories where id = $1`, [w.category])).rows[0]!.name;
    await importRows(w.alice, [row('對應', { category: name.toUpperCase() })]);
    const ev = await c.query<{ category_id: string | null; category_custom: string | null }>(`select category_id, category_custom from public.events where project_id = $1`, [w.project]);
    expect(ev.rows[0]).toEqual({ category_id: w.category, category_custom: null });
  });

  it('名稱只對應這個 project 的類別，別的 project 的同名類別當作自行輸入', async () => {
    const name = `只在別處-${Date.now()}`;
    await c.query(`update public.categories set name = $2 where id = $1`, [w.otherCategory, name]);
    await importRows(w.alice, [row('別處類別', { category: name })]);
    const ev = await c.query<{ category_id: string | null; category_custom: string | null }>(`select category_id, category_custom from public.events where project_id = $1`, [w.project]);
    expect(ev.rows[0]).toEqual({ category_id: null, category_custom: name });
  });

  it('重複列跳過並計數：檔案內重複、與自己既有事件重複；別人的相同內容不算重複', async () => {
    await createEvent(c, w.bob, w.project, { what: '一' });
    const first = await importRows(w.alice, [row('一'), row('一'), row('二')]);
    expect(first.rows[0]!.r).toEqual({ created: 2, skipped_duplicates: 1 });
    const again = await importRows(w.alice, [row('一'), row('二')]);
    expect(again.rows[0]!.r).toEqual({ created: 0, skipped_duplicates: 2 });
  });

  it('超過筆數上限整批拒絕', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => row(`事件 ${i}`));
    const f = await fails(importRows(w.alice, rows));
    expect(f.message).toBe('import_invalid');
  });

  it('其中一列的 tag 不合格，前面合格的列也不寫入', async () => {
    const before = await eventCount();
    const f = await fails(importRows(w.alice, [row('好'), row('壞', { tags: ['x'.repeat(31)] })]));
    expect(f.message).toBe('import_invalid');
    expect(await eventCount()).toBe(before);
  });
});

describe('資料庫整體設定', () => {
  it('public 與 private 的每張資料表都啟用 RLS', async () => {
    const r = await c.query<{ t: string }>(
      `select n.nspname || '.' || cl.relname as t
       from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
       where cl.relkind in ('r', 'p') and n.nspname in ('public', 'private') and not cl.relrowsecurity`,
    );
    expect(r.rows).toEqual([]);
  });

  it('anon 對 public 沒有任何資料表權限，也不能執行任何函式', async () => {
    const tables = await c.query<{ t: string }>(
      `select cl.relname as t from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
       where n.nspname = 'public' and cl.relkind in ('r', 'v', 'm', 'p')
         and (has_table_privilege('anon', cl.oid, 'select') or has_table_privilege('anon', cl.oid, 'insert')
              or has_table_privilege('anon', cl.oid, 'update') or has_table_privilege('anon', cl.oid, 'delete'))`,
    );
    expect(tables.rows).toEqual([]);
    const fns = await c.query<{ f: string }>(
      `select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`,
    );
    expect(fns.rows).toEqual([]);
  });

  it('authenticated 對 events、event_tags、event_revisions、audit_log、profiles、tags 沒有直接寫入的資料表層級權限，tags 連欄位層級也沒有', async () => {
    const r = await c.query<{ t: string }>(
      `select cl.relname as t from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
       where n.nspname = 'public' and cl.relname in ('events', 'event_tags', 'event_revisions', 'audit_log', 'profiles', 'projects', 'project_members', 'tags')
         and (has_table_privilege('authenticated', cl.oid, 'insert') or has_table_privilege('authenticated', cl.oid, 'delete')
              or has_table_privilege('authenticated', cl.oid, 'truncate'))`,
    );
    expect(r.rows).toEqual([]);
  });

  it('tags 沒有任何欄位層級的新增或修改權限', async () => {
    const r = await c.query<{ ok: boolean }>(`select has_any_column_privilege('authenticated', 'public.tags', 'insert, update') as ok`);
    expect(r.rows[0]!.ok).toBe(false);
  });
});
