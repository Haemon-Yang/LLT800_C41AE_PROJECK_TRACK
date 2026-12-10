// 事件標題（遷移檔 20261213100100）：選填、上限 100 字、修改紀錄、匯入、舊版呼叫相容。
// 在真實資料庫上以各身分執行，不經過前端。每個測試結束都回復。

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

describe('10. 事件標題', () => {
  it('沒給標題就是空字串；給了就存（前後空白去掉）', async () => {
    expect((await createEvent(c, w.alice, w.project)).title).toBe('');
    expect((await createEvent(c, w.alice, w.project, { title: '  登入頁改版  ' })).title).toBe('登入頁改版');
  });

  it('標題上限 100 字：100 字可以，101 字被拒', async () => {
    await createEvent(c, w.alice, w.project, { title: 'a'.repeat(100) });
    const f = await fails(createEvent(c, w.alice, w.project, { title: 'a'.repeat(101) }));
    expect(f.message).toBe('title_too_long');
  });

  it('修改標題會產生新版本；沒傳標題（舊版前端）不會把標題清掉；傳空字串才會清空', async () => {
    const e = await createEvent(c, w.alice, w.project, { title: '原標題' });
    const renamed = await updateEvent(c, w.alice, e.id, e.revision, { title: '新標題' });
    expect(renamed.title).toBe('新標題');
    expect(renamed.revision).toBe(e.revision + 1);
    const untouched = await updateEvent(c, w.alice, e.id, renamed.revision, { what: '只改內容' });
    expect(untouched.title).toBe('新標題');
    const cleared = await updateEvent(c, w.alice, e.id, untouched.revision, { what: '只改內容', title: '' });
    expect(cleared.title).toBe('');
  });

  it('只有標題不同的修改紀錄快照有記下標題', async () => {
    const e = await createEvent(c, w.alice, w.project, { title: 'A' });
    await updateEvent(c, w.alice, e.id, e.revision, { title: 'B' });
    const r = await as(c, w.alice, () =>
      c.query<{ snapshot: { title?: string } }>(
        `select snapshot from public.event_revisions where event_id = $1 order by revision`,
        [e.id],
      ),
    );
    expect(r.rows.map((row) => row.snapshot.title)).toEqual(['A', 'B']);
  });

  it('匯入：title 欄選填；太長整批拒絕；舊檔（沒有 title）照舊可匯入', async () => {
    const rows = [{ event_date: '2020-01-02', what: 'x', title: '匯入的標題' }, { event_date: '2020-01-03', what: 'y' }];
    await as(c, w.alice, () => c.query(`select public.import_events($1::uuid, $2::jsonb)`, [w.project, JSON.stringify(rows)]));
    const r = await as(c, w.alice, () =>
      c.query<{ what: string; title: string }>(`select what, title from public.events where project_id = $1 order by what`, [w.project]),
    );
    expect(r.rows).toEqual([{ what: 'x', title: '匯入的標題' }, { what: 'y', title: '' }]);

    const bad = [{ event_date: '2020-01-04', what: 'z', title: 'a'.repeat(101) }];
    const f = await fails(
      as(c, w.alice, () => c.query(`select public.import_events($1::uuid, $2::jsonb)`, [w.project, JSON.stringify(bad)])),
    );
    expect(f.detail ?? f.message).toContain('title_too_long');
  });
});
