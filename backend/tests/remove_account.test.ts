// 管理者移除帳號（匿名化移除，遷移檔 20261211100100）。
// 在真實資料庫上以各身分執行，不經過前端與 Edge Function（刪除登入身分那一步只在 Edge Function）。每個測試結束都回復。
// 角色：alice＝做過事件的人，bob＝其他成員，admin＝管理者，disabled／pending 是原本就有的測試帳號。

import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, connect, createEvent, createWorld, fails, updateEvent, type World } from './helpers';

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

const disable = (id: string) => c.query(`update public.profiles set status = 'disabled' where id = $1`, [id]);
const assertCan = (who: string, target: string) => as(c, who, () => c.query(`select public.admin_assert_can_remove_account($1::uuid)`, [target]));
const finish = (who: string, target: string) => as(c, who, () => c.query(`select public.admin_finish_remove_account($1::uuid)`, [target]));

describe('16. 管理者移除帳號', () => {
  it('只有已停用的帳號可以移除；成員、待核准、已停用、訪客自己都不能呼叫', async () => {
    await assertCan(w.admin, w.disabled);
    for (const who of [w.alice, w.pending, w.disabled]) {
      const f = await fails(assertCan(who, w.bob));
      expect(f.code).toBe('PB403');
    }
    const anon = await fails(as(c, 'anon', () => c.query(`select public.admin_assert_can_remove_account($1::uuid)`, [w.bob])));
    expect(anon.code).toBe('42501');
  });

  it('還沒停用、對自己、不存在、已移除，都被擋', async () => {
    const approved = await fails(assertCan(w.admin, w.alice));
    expect(approved.code).toBe('PB422');
    expect(approved.message).toContain('not_disabled');
    const self = await fails(assertCan(w.admin, w.admin));
    expect(self.code).toBe('PB403');
    const missing = await fails(as(c, w.admin, () => c.query(`select public.admin_assert_can_remove_account(gen_random_uuid())`)));
    expect(missing.code).toBe('PB404');
    await finish(w.admin, w.disabled);
    const again = await fails(assertCan(w.admin, w.disabled));
    expect(again.code).toBe('PB422');
    expect(again.message).toContain('already_removed');
  });

  it('移除後：email 換成占位、顯示名稱保留、移出所有 project，並寫稽核（不含 email）', async () => {
    const before = (await c.query<{ display_name: string }>(`select display_name from public.profiles where id = $1`, [w.alice])).rows[0]!;
    await createEvent(c, w.alice, w.project);
    await disable(w.alice);
    await finish(w.admin, w.alice);
    const after = (await c.query<{ email: string; display_name: string; removed_at: string | null; status: string }>(
      `select email, display_name, removed_at, status from public.profiles where id = $1`, [w.alice],
    )).rows[0]!;
    expect(after.email).toBe(`removed-${w.alice}@removed.invalid`);
    expect(after.display_name).toBe(before.display_name);
    expect(after.removed_at).not.toBeNull();
    expect(after.status).toBe('disabled');
    const members = await c.query(`select 1 from public.project_members where user_id = $1`, [w.alice]);
    expect(members.rowCount).toBe(0);
    const audit = await c.query<{ actor_id: string; detail: unknown }>(
      `select actor_id, detail from public.audit_log where target_id = $1 and action = 'account.remove'`, [w.alice],
    );
    expect(audit.rows).toEqual([{ actor_id: w.admin, detail: { events_kept: 1 } }]);
  });

  it('事件、修改歷史都保留，其他成員仍讀得到，名單仍列出原本的名字（標為已移除）', async () => {
    const e = await createEvent(c, w.alice, w.project, { what: '離職前做的事' });
    await disable(w.alice);
    await finish(w.admin, w.alice);
    const seen = await as(c, w.bob, () => c.query<{ id: string; user_id: string }>(`select id, user_id from public.events where id = $1`, [e.id]));
    expect(seen.rows).toEqual([{ id: e.id, user_id: w.alice }]);
    const revisions = await as(c, w.bob, () => c.query(`select 1 from public.event_revisions where event_id = $1`, [e.id]));
    expect(revisions.rowCount).toBeGreaterThan(0);
    const list = await as(c, w.bob, () => c.query<{ id: string; display_name: string; is_lead: boolean; is_removed: boolean }>(`select * from public.list_project_members($1::uuid)`, [w.project]));
    const removed = list.rows.filter((m) => m.id === w.alice);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ is_lead: false, is_removed: true });
    expect(list.rows.filter((m) => m.is_removed).map((m) => m.id)).toEqual([w.alice]);
  });

  it('沒有留下事件的已移除帳號不出現在名單', async () => {
    await finish(w.admin, w.disabled);
    const list = await as(c, w.bob, () => c.query<{ id: string }>(`select id from public.list_project_members($1::uuid)`, [w.project]));
    expect(list.rows.map((m) => m.id)).not.toContain(w.disabled);
  });

  it('移除後不能再啟用或核准', async () => {
    await finish(w.admin, w.disabled);
    const f = await fails(as(c, w.admin, () => c.query(`select public.admin_set_account_status($1::uuid, 'approved')`, [w.disabled])));
    expect(f.code).toBe('PB422');
    expect(f.message).toContain('account_removed');
  });

  it('被移除的人不能再自己讀寫資料（已停用）', async () => {
    await createEvent(c, w.alice, w.project);
    await disable(w.alice);
    await finish(w.admin, w.alice);
    const read = await as(c, w.alice, () => c.query(`select 1 from public.events`));
    expect(read.rowCount).toBe(0);
  });
});

describe('17. 被指派人被移除', () => {
  async function assigned() {
    await as(c, w.admin, () => c.query(`select public.admin_set_project_lead($1::uuid, $2::uuid, true)`, [w.project, w.alice]));
    const r = await as(c, w.alice, () =>
      c.query<{ e: { id: string; revision: number } }>(
        `select public.assign_event($1::uuid, $2::uuid, '2020-01-02'::date, '指派的事', '', '', null, null, '{}'::text[], null, null, null, '[]'::jsonb, null) as e`,
        [w.project, w.bob],
      ),
    );
    return r.rows[0]!.e;
  }

  it('指派紀錄保留，名單仍列出被指派人的名字（已移除）；lead 可以改派給別人', async () => {
    const e = await assigned();
    await disable(w.bob);
    await finish(w.admin, w.bob);
    const list = await as(c, w.alice, () => c.query<{ id: string; is_removed: boolean }>(`select id, is_removed from public.list_project_members($1::uuid)`, [w.project]));
    expect(list.rows.find((m) => m.id === w.bob)?.is_removed).toBe(true);
    const row = (await c.query<{ assignee_id: string }>(`select assignee_id from public.events where id = $1`, [e.id])).rows[0]!;
    expect(row.assignee_id).toBe(w.bob);
    // lead 仍可修改自己的事件（被指派人沒變，不重新檢查）。
    const edited = await updateEvent(c, w.alice, e.id, e.revision, { what: '改了內容', basic: 'todo', agile: 'new' });
    expect(edited.what).toBe('改了內容');
    const moved = await as(c, w.alice, () =>
      c.query<{ e: { assignee_id: string } }>(`select public.reassign_event($1::uuid, $2::int, $3::uuid) as e`, [e.id, edited.revision, w.admin2]),
    );
    expect(moved.rows[0]!.e.assignee_id).toBe(w.admin2);
  });
});
