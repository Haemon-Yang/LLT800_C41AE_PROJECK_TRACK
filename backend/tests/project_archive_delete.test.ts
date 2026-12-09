// 管理者封存與刪除 project（遷移檔 20261212110100）。
// 在真實資料庫上以各身分執行，不經過前端。每個測試結束都回復。

import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, connect, createEvent, createWorld, fails, type World } from './helpers';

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

const archive = (who: string, project: string, archived: boolean) =>
  as(c, who, () => c.query(`select public.admin_set_project_archived($1::uuid, $2::boolean)`, [project, archived]));
const remove = (who: string, project: string) => as(c, who, () => c.query(`select public.admin_delete_project($1::uuid)`, [project]));
const countAs = async (who: string, table: string): Promise<number> => {
  const r = await as(c, who, () => c.query<{ n: string }>(`select count(*) as n from public.${table}`));
  return Number(r.rows[0]!.n);
};
const ownerCount = async (table: string, project: string): Promise<number> =>
  Number((await c.query<{ n: string }>(`select count(*) as n from public.${table} where project_id = $1`, [project])).rows[0]!.n);

describe('權限：只有管理者能封存與刪除', () => {
  it('成員、待核准、已停用、訪客都不行', async () => {
    for (const who of [w.alice, w.pending, w.disabled]) {
      expect((await fails(archive(who, w.project, true))).code, who).toBe('PB403');
      expect((await fails(remove(who, w.otherProject))).code, who).toBe('PB403');
    }
    expect((await fails(archive('anon', w.project, true))).code).toBe('42501');
    expect((await fails(remove('anon', w.otherProject))).code).toBe('42501');
    const row = await c.query(`select 1 from public.projects where id = $1 and archived_at is null`, [w.otherProject]);
    expect(row.rowCount).toBe(1);
  });

  it('不存在的 project 回 not_found', async () => {
    const missing = '00000000-0000-0000-0000-000000000000';
    expect((await fails(archive(w.admin, missing, true))).code).toBe('PB404');
    expect((await fails(remove(w.admin, missing))).code).toBe('PB404');
  });
});

describe('封存', () => {
  it('封存後成員讀不到也寫不進該 project，資料保留；還原後恢復', async () => {
    const ev = await createEvent(c, w.alice, w.project, { what: '封存前的事件', categoryId: w.category });
    expect(await countAs(w.bob, 'events')).toBe(1);
    expect(await countAs(w.bob, 'categories')).toBeGreaterThan(0);

    await archive(w.admin, w.project, true);

    // 成員：事件、類別、project 都讀不到；不能新增事件、不能改類別
    expect(await countAs(w.bob, 'events')).toBe(0);
    expect(await countAs(w.bob, 'categories')).toBe(0);
    const projects = await as(c, w.bob, () => c.query<{ id: string }>(`select id from public.projects`));
    expect(projects.rows.map((p) => p.id)).not.toContain(w.project);
    expect((await fails(createEvent(c, w.alice, w.project))).code).toBe('PB403');
    expect((await fails(as(c, w.bob, () => c.query(`select * from public.list_project_members($1)`, [w.project])))).code).toBe('PB403');
    const upd = await as(c, w.bob, () => c.query(`update public.categories set name = 'x' where id = $1`, [w.category]));
    expect(upd.rowCount).toBe(0);

    // 資料都還在（以資料表擁有者身分查）
    expect(await ownerCount('events', w.project)).toBe(1);
    expect(await ownerCount('categories', w.project)).toBeGreaterThan(0);
    // 管理者仍看得到 project 本身（帳號管理要能還原）
    const adminSees = await as(c, w.admin, () => c.query<{ id: string }>(`select id from public.projects`));
    expect(adminSees.rows.map((p) => p.id)).toContain(w.project);

    // 另一個 project 不受影響
    expect(await countAs(w.alice, 'projects')).toBeGreaterThanOrEqual(1);

    await archive(w.admin, w.project, false);
    expect(await countAs(w.bob, 'events')).toBe(1);
    const back = await as(c, w.bob, () => c.query<{ what: string }>(`select what from public.events where id = $1`, [ev.id]));
    expect(back.rows[0]!.what).toBe('封存前的事件');
  });

  it('封存與還原各寫一筆稽核，不含內容', async () => {
    await archive(w.admin, w.project, true);
    await archive(w.admin, w.project, false);
    const audit = await c.query<{ actor_id: string; action: string; detail: unknown }>(
      `select actor_id, action, detail from public.audit_log where target_type = 'project' and target_id = $1 and action in ('project.archive','project.restore') order by id`,
      [w.project],
    );
    expect(audit.rows.map((a) => [a.actor_id, a.action, a.detail])).toEqual([
      [w.admin, 'project.archive', {}],
      [w.admin, 'project.restore', {}],
    ]);
  });
});

describe('刪除：只能刪除沒有事件的 project', () => {
  it('有事件（含已標記刪除的）就拒絕，什麼都不動', async () => {
    const ev = await createEvent(c, w.alice, w.project);
    expect(await fails(remove(w.admin, w.project)).then((f) => [f.code, f.message])).toEqual(['PB422', 'project_not_empty']);
    // 標記刪除後仍然算有事件
    await as(c, w.alice, () => c.query(`select public.delete_event($1::uuid, $2::integer)`, [ev.id, ev.revision]));
    expect(await fails(remove(w.admin, w.project)).then((f) => f.message)).toBe('project_not_empty');
    expect(await ownerCount('events', w.project)).toBe(1);
    expect(await ownerCount('project_members', w.project)).toBeGreaterThan(0);
    expect(await ownerCount('categories', w.project)).toBeGreaterThan(0);
  });

  it('沒有事件就刪除，連同成員關係、類別、tag，並寫稽核（記名稱與成員數）', async () => {
    const name = (await c.query<{ name: string }>(`select name from public.projects where id = $1`, [w.otherProject])).rows[0]!.name;
    await as(c, w.alice, () => c.query(`select public.create_tag($1::uuid, 'temp')`, [w.otherProject]));
    expect(await ownerCount('tags', w.otherProject)).toBe(1);

    await remove(w.admin, w.otherProject);

    expect((await c.query(`select 1 from public.projects where id = $1`, [w.otherProject])).rowCount).toBe(0);
    for (const table of ['project_members', 'categories', 'tags']) expect(await ownerCount(table, w.otherProject), table).toBe(0);
    // 其他 project 不受影響
    expect((await c.query(`select 1 from public.projects where id = $1`, [w.project])).rowCount).toBe(1);

    const audit = await c.query<{ actor_id: string; detail: { name: string; members_removed: number } }>(
      `select actor_id, detail from public.audit_log where action = 'project.delete' and target_id = $1`,
      [w.otherProject],
    );
    expect(audit.rows).toEqual([{ actor_id: w.admin, detail: { name, members_removed: 1 } }]);
  });

  it('已封存、沒有事件的 project 也能刪除', async () => {
    await archive(w.admin, w.otherProject, true);
    await remove(w.admin, w.otherProject);
    expect((await c.query(`select 1 from public.projects where id = $1`, [w.otherProject])).rowCount).toBe(0);
  });
});
