// 階段 B：project lead、指派、全權交付（遷移檔 20261210100100）。
// 在真實資料庫上以各身分執行，不經過前端。每個測試結束都回復。
// 角色：alice＝lead，bob＝被指派人，admin2＝其他成員（也是管理者，用來證明管理者改不了別人的事件）。

import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, connect, createEvent, createWorld, fails, owner, updateEvent, type EventJson, type World } from './helpers';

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

const setLead = (who: string, project: string, user: string, on: boolean) =>
  as(c, who, () => c.query(`select public.admin_set_project_lead($1::uuid, $2::uuid, $3::boolean)`, [project, user, on]));

async function assign(who: string, assignee: string, o: { project?: string; due?: string | null; today?: string } = {}): Promise<EventJson> {
  const r = await as(c, who, () =>
    c.query<{ e: EventJson }>(
      `select public.assign_event($1::uuid, $2::uuid, '2020-01-02'::date, '指派的事', '', '', null, null, '{}'::text[], $3::date, null, null, '[]'::jsonb, $4::date) as e`,
      [o.project ?? w.project, assignee, o.due ?? null, o.today ?? null],
    ),
  );
  return r.rows[0]!.e;
}

const call = <T extends pg.QueryResultRow = { e: EventJson }>(who: string, sql: string, params: unknown[]) =>
  as(c, who, () => c.query<T>(sql, params));

const setBasic = (who: string, id: string, rev: number, status: string) =>
  call(who, `select public.set_basic_status($1::uuid, $2::int, $3) as e`, [id, rev, status]).then((r) => r.rows[0]!.e);
const setFull = (who: string, id: string, rev: number, on: boolean) =>
  call(who, `select public.set_event_full_control($1::uuid, $2::int, $3::boolean) as e`, [id, rev, on]).then((r) => r.rows[0]!.e);
const reassign = (who: string, id: string, rev: number, to: string) =>
  call(who, `select public.reassign_event($1::uuid, $2::int, $3::uuid) as e`, [id, rev, to]).then((r) => r.rows[0]!.e);

async function leadWithAssignment(): Promise<EventJson> {
  await setLead(w.admin, w.project, w.alice, true);
  return assign(w.alice, w.bob);
}

describe('10. project lead 只能由管理者設定', () => {
  it('管理者可設定與取消，一個 project 可有多位，並寫入稽核', async () => {
    await setLead(w.admin, w.project, w.alice, true);
    await setLead(w.admin, w.project, w.bob, true);
    const r = await call<{ id: string; is_lead: boolean }>(w.alice, `select * from public.list_project_members($1::uuid)`, [w.project]);
    expect(r.rows.filter((m) => m.is_lead).map((m) => m.id).sort()).toEqual([w.alice, w.bob].sort());
    await setLead(w.admin, w.project, w.bob, false);
    const audit = await owner<{ detail: { user_id: string; is_lead: boolean } }>(
      c,
      `select detail from public.audit_log where action = 'project.lead_set' and target_id = $1 order by id`,
      [w.project],
    );
    expect(audit.rows.map((a) => [a.detail.user_id, a.detail.is_lead])).toEqual([
      [w.alice, true],
      [w.bob, true],
      [w.bob, false],
    ]);
  });

  it('成員、lead 自己都不能設定；也不能直接寫資料表', async () => {
    expect((await fails(setLead(w.alice, w.project, w.alice, true))).code).toBe('PB403');
    await setLead(w.admin, w.project, w.alice, true);
    expect((await fails(setLead(w.alice, w.project, w.bob, true))).code).toBe('PB403');
    await fails(as(c, w.alice, () => c.query(`update public.project_members set is_lead = true where user_id = $1`, [w.bob])));
  });

  it('只能設定該 project 已核准的成員', async () => {
    expect((await fails(setLead(w.admin, w.project, w.pending, true))).message).toBe('not_member');
    expect((await fails(setLead(w.admin, w.otherProject, w.bob, true))).message).toBe('not_member');
    expect((await fails(setLead(w.admin, w.project, w.disabled, true))).message).toBe('not_member');
  });
});

describe('11. 指派', () => {
  it('不是 lead 不能指派；管理者不是 lead 也不能', async () => {
    expect((await fails(assign(w.alice, w.bob))).code).toBe('PB403');
    expect((await fails(assign(w.admin, w.bob))).code).toBe('PB403');
  });

  it('lead 指派：擁有者是 lead，記錄被指派人與指派日，預設 To Do／New，沒有全權交付', async () => {
    const e = await leadWithAssignment();
    expect(e.user_id).toBe(w.alice);
    expect(e.assignee_id).toBe(w.bob);
    expect(e.assigned_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([e.status_basic, e.status_agile, e.full_control]).toEqual(['todo', 'new', false]);
  });

  it('被指派人必須是同 project 已核准成員，且不是自己', async () => {
    await setLead(w.admin, w.project, w.alice, true);
    await setLead(w.admin, w.otherProject, w.alice, true);
    expect((await fails(assign(w.alice, w.alice))).message).toBe('assignee_invalid');
    expect((await fails(assign(w.alice, w.pending))).message).toBe('assignee_invalid');
    expect((await fails(assign(w.alice, w.disabled))).message).toBe('assignee_invalid');
    expect((await fails(assign(w.alice, w.bob, { project: w.otherProject }))).message).toBe('assignee_invalid');
  });

  it('資料表約束：有被指派人就一定有指派日；沒有被指派人不能有全權交付', async () => {
    const e = await leadWithAssignment();
    await expect(owner(c, `update public.events set assigned_date = null where id = $1`, [e.id])).rejects.toThrow();
    const plain = await createEvent(c, w.alice, w.project);
    await expect(owner(c, `update public.events set full_control = true where id = $1`, [plain.id])).rejects.toThrow();
  });

  it('指派產生修改紀錄，快照含被指派人與指派日', async () => {
    const e = await leadWithAssignment();
    const r = await owner<{ snapshot: { assignee_id: string; assigned_date: string; full_control: boolean } }>(
      c,
      `select snapshot from public.event_revisions where event_id = $1 order by revision`,
      [e.id],
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.snapshot).toMatchObject({ assignee_id: w.bob, assigned_date: e.assigned_date, full_control: false });
  });

  it('被指派人與其他成員都讀得到', async () => {
    const e = await leadWithAssignment();
    for (const who of [w.bob, w.admin2]) {
      const r = await call<{ id: string }>(who, `select id from public.events where id = $1`, [e.id]);
      expect(r.rows).toHaveLength(1);
    }
  });
});

describe('12. 被指派人預設只能改 Basic 狀態', () => {
  it('被指派人改 Basic 成功，擁有者不變、版本加一', async () => {
    const e = await leadWithAssignment();
    const next = await setBasic(w.bob, e.id, e.revision, 'doing');
    expect(next.status_basic).toBe('doing');
    expect(next.user_id).toBe(w.alice);
    expect(next.revision).toBe(e.revision + 1);
    expect((await fails(setBasic(w.bob, e.id, e.revision, 'done'))).code).toBe('PB409');
    expect((await fails(setBasic(w.bob, e.id, next.revision, 'closed'))).message).toBe('status_basic_invalid');
  });

  it('被指派人不能改內容、Agile、日期，也不能刪除、改派、全權交付', async () => {
    const e = await leadWithAssignment();
    expect((await fails(updateEvent(c, w.bob, e.id, e.revision, { what: '偷改', basic: 'todo', agile: 'new' }))).code).toBe('PB403');
    expect((await fails(updateEvent(c, w.bob, e.id, e.revision, { what: '指派的事', basic: 'todo', agile: 'closed' }))).code).toBe('PB403');
    expect((await fails(call(w.bob, `select public.delete_event($1::uuid, $2::int)`, [e.id, e.revision]))).code).toBe('PB403');
    expect((await fails(reassign(w.bob, e.id, e.revision, w.admin2))).code).toBe('PB403');
    expect((await fails(setFull(w.bob, e.id, e.revision, true))).code).toBe('PB403');
  });

  it('其他成員與管理者都不能改別人被指派的事件', async () => {
    const e = await leadWithAssignment();
    for (const who of [w.admin2, w.admin]) {
      expect((await fails(setBasic(who, e.id, e.revision, 'done'))).code).toBe('PB403');
      expect((await fails(updateEvent(c, who, e.id, e.revision, { what: 'x' }))).code).toBe('PB403');
      expect((await fails(setFull(who, e.id, e.revision, true))).code).toBe('PB403');
    }
  });

  it('擁有者（lead）自己可以改全部，也可以幫忙改 Basic', async () => {
    const e = await leadWithAssignment();
    const a = await updateEvent(c, w.alice, e.id, e.revision, { what: '改過', basic: 'doing', agile: 'active' });
    expect([a.what, a.status_agile, a.assignee_id]).toEqual(['改過', 'active', w.bob]);
    const b = await setBasic(w.alice, a.id, a.revision, 'done');
    expect(b.status_basic).toBe('done');
  });

  it('沒被指派過的事件，其他人用 set_basic_status 被擋', async () => {
    const plain = await createEvent(c, w.alice, w.project);
    expect((await fails(setBasic(w.bob, plain.id, plain.revision, 'done'))).code).toBe('PB403');
  });
});

describe('13. 全權交付與改派', () => {
  it('交付後被指派人可改內容與 Agile，仍不能刪除、改派、收回；收回後又被擋', async () => {
    const e = await leadWithAssignment();
    const on = await setFull(w.alice, e.id, e.revision, true);
    expect(on.full_control).toBe(true);
    const edited = await updateEvent(c, w.bob, on.id, on.revision, { what: '被指派人改的', basic: 'doing', agile: 'resolved', due: '2999-01-01' });
    expect([edited.what, edited.status_agile, edited.due_date, edited.user_id, edited.assignee_id]).toEqual([
      '被指派人改的',
      'resolved',
      '2999-01-01',
      w.alice,
      w.bob,
    ]);
    expect((await fails(call(w.bob, `select public.delete_event($1::uuid, $2::int)`, [edited.id, edited.revision]))).code).toBe('PB403');
    expect((await fails(reassign(w.bob, edited.id, edited.revision, w.admin2))).code).toBe('PB403');
    expect((await fails(setFull(w.bob, edited.id, edited.revision, false))).code).toBe('PB403');
    const off = await setFull(w.alice, edited.id, edited.revision, false);
    expect(off.full_control).toBe(false);
    expect((await fails(updateEvent(c, w.bob, off.id, off.revision, { what: '又改' }))).code).toBe('PB403');
  });

  it('改派：換被指派人、重新記錄指派日、收回全權交付；舊的被指派人失去權限', async () => {
    const e = await leadWithAssignment();
    const on = await setFull(w.alice, e.id, e.revision, true);
    await owner(c, `update public.events set assigned_date = '2020-01-01' where id = $1`, [e.id]);
    // 擁有者連線直接改欄位也會讓資料庫加一個版本。
    const re = await reassign(w.alice, on.id, on.revision + 1, w.admin2);
    expect(re.assignee_id).toBe(w.admin2);
    expect(re.full_control).toBe(false);
    expect(re.assigned_date).not.toBe('2020-01-01');
    expect((await fails(setBasic(w.bob, re.id, re.revision, 'done'))).code).toBe('PB403');
    expect((await setBasic(w.admin2, re.id, re.revision, 'done')).status_basic).toBe('done');
  });

  it('改派給不合格的人被擋；沒被指派過的事件不能改派或全權交付', async () => {
    const e = await leadWithAssignment();
    expect((await fails(reassign(w.alice, e.id, e.revision, w.pending))).message).toBe('assignee_invalid');
    expect((await fails(reassign(w.alice, e.id, e.revision, w.alice))).message).toBe('assignee_invalid');
    const plain = await createEvent(c, w.alice, w.project);
    expect((await fails(reassign(w.alice, plain.id, plain.revision, w.bob))).message).toBe('not_assigned');
    expect((await fails(setFull(w.alice, plain.id, plain.revision, true))).message).toBe('not_assigned');
  });

  it('已標記刪除的事件不能再改派、交付、改狀態', async () => {
    const e = await leadWithAssignment();
    const del = await call(w.alice, `select public.delete_event($1::uuid, $2::int) as e`, [e.id, e.revision]);
    const d = del.rows[0]!.e;
    expect((await fails(setFull(w.alice, d.id, d.revision, true))).message).toBe('event_deleted');
    expect((await fails(reassign(w.alice, d.id, d.revision, w.admin2))).message).toBe('event_deleted');
    expect((await fails(setBasic(w.bob, d.id, d.revision, 'done'))).code).toBe('PB404');
  });
});

describe('14. lead 被取消、被移出或停用', () => {
  it('取消 lead 後：既有紀錄與被指派人不變，不能再指派或改派，自己的事件還能改', async () => {
    const e = await leadWithAssignment();
    await setLead(w.admin, w.project, w.alice, false);
    expect((await fails(assign(w.alice, w.bob))).code).toBe('PB403');
    expect((await fails(reassign(w.alice, e.id, e.revision, w.admin2))).code).toBe('PB403');
    const same = await call<{ assignee_id: string; user_id: string }>(w.bob, `select assignee_id, user_id from public.events where id = $1`, [e.id]);
    expect(same.rows[0]).toEqual({ assignee_id: w.bob, user_id: w.alice });
    expect((await setBasic(w.bob, e.id, e.revision, 'doing')).status_basic).toBe('doing');
    const mine = await call(w.alice, `select public.update_event($1::uuid, $2::int, '2020-01-02'::date, 'x', '', '', null, null, '{}'::text[], null::date, 'todo', 'new', '[]'::jsonb, null) as e`, [e.id, e.revision + 1]);
    expect(mine.rows[0]!.e.what).toBe('x');
  });

  it('lead 被移出 project 或停用後，指派紀錄保留，也不能再指派', async () => {
    const e = await leadWithAssignment();
    await as(c, w.admin, () => c.query(`select public.admin_remove_project_member($1::uuid, $2::uuid)`, [w.project, w.alice]));
    expect((await fails(assign(w.alice, w.bob))).code).toBe('PB403');
    const kept = await owner<{ assignee_id: string }>(c, `select assignee_id from public.events where id = $1`, [e.id]);
    expect(kept.rows[0]!.assignee_id).toBe(w.bob);
  });

  it('新的 lead 由管理者另行指定，可指派，但不能改別人 lead 的事件', async () => {
    const e = await leadWithAssignment();
    await setLead(w.admin, w.project, w.admin2, true);
    const mine = await assign(w.admin2, w.bob);
    expect(mine.user_id).toBe(w.admin2);
    expect((await fails(updateEvent(c, w.admin2, e.id, e.revision, { what: 'x' }))).code).toBe('PB403');
    expect((await fails(reassign(w.admin2, e.id, e.revision, w.bob))).code).toBe('PB403');
  });
});

describe('15. 匯入與一般事件不受影響', () => {
  it('匯入的事件沒有被指派人；一般事件仍只有擁有者能改', async () => {
    await as(c, w.alice, () =>
      c.query(`select public.import_events($1::uuid, '[{"event_date":"2020-01-03","what":"匯入"}]'::jsonb)`, [w.project]),
    );
    const r = await owner<{ assignee_id: string | null; full_control: boolean }>(c, `select assignee_id, full_control from public.events where what = '匯入' and user_id = $1`, [w.alice]);
    expect(r.rows[0]).toEqual({ assignee_id: null, full_control: false });
    const plain = await createEvent(c, w.alice, w.project);
    expect((await fails(updateEvent(c, w.bob, plain.id, plain.revision, { what: 'x' }))).code).toBe('PB403');
  });
});
