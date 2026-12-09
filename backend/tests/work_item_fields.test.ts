// 階段 A：事件的期限、兩種狀態、連結（遷移檔 20261209100100）。
// 在真實資料庫上以各身分執行，不經過前端。每個測試結束都回復。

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

const createWithLinksJson = (links: string) =>
  as(c, w.alice, () =>
    c.query(
      `select public.create_event($1::uuid, '2020-01-02'::date, 'x', '', '', null, null, '{}'::text[], null::date, 'done', 'closed', $2::jsonb)`,
      [w.project, links],
    ),
  );

describe('9. 工作項目欄位：期限、兩種狀態、連結', () => {
  it('預設：沒有期限、done、closed、沒有連結', async () => {
    const e = await createEvent(c, w.alice, w.project);
    expect(e.due_date).toBeNull();
    expect(e.status_basic).toBe('done');
    expect(e.status_agile).toBe('closed');
    expect(e.links).toEqual([]);
  });

  it('可存期限（可為未來）與狀態；期限不可早於開始日，同一天可以', async () => {
    const e = await createEvent(c, w.alice, w.project, { date: '2020-01-02', due: '2999-01-01', basic: 'doing', agile: 'active' });
    expect(e.due_date).toBe('2999-01-01');
    expect([e.status_basic, e.status_agile]).toEqual(['doing', 'active']);
    await createEvent(c, w.alice, w.project, { date: '2020-01-02', due: '2020-01-02' });
    const f = await fails(createEvent(c, w.alice, w.project, { date: '2020-01-02', due: '2020-01-01' }));
    expect(f.message).toBe('due_before_start');
  });

  it('開始日仍不可晚於今天，期限不受這條限制', async () => {
    const f = await fails(createEvent(c, w.alice, w.project, { date: '2999-01-01', due: '2999-02-01' }));
    expect(f.message).toBe('future_date');
  });

  it('狀態值不合法就拒絕', async () => {
    expect((await fails(createEvent(c, w.alice, w.project, { basic: 'finished' }))).message).toBe('status_basic_invalid');
    expect((await fails(createEvent(c, w.alice, w.project, { agile: 'Done' }))).message).toBe('status_agile_invalid');
  });

  it('連結只接受 http(s)、最多 10 個、網址與標題有長度上限', async () => {
    const ok = await createEvent(c, w.alice, w.project, { links: [{ url: 'https://example.com/a', title: '設計稿' }, { url: 'http://example.com' }] });
    expect(ok.links).toHaveLength(2);
    const bads: unknown[][] = [
      [{ url: 'javascript:alert(1)' }],
      [{ url: 'data:text/html,x' }],
      [{ url: 'ftp://example.com' }],
      [{ url: 'https://exa mple.com' }],
      [{ url: 'https://example.com', title: 'x'.repeat(101) }],
      [{ url: `https://example.com/${'a'.repeat(2000)}` }],
      Array.from({ length: 11 }, (_, i) => ({ url: `https://example.com/${i}` })),
    ];
    for (const bad of bads) {
      expect((await fails(createEvent(c, w.alice, w.project, { links: bad }))).message).toBe('links_invalid');
    }
  });

  it('連結的形狀不對（非陣列、非物件、多餘欄位、網址不是字串）也拒絕', async () => {
    for (const bad of ['{"url":"https://example.com"}', '["https://example.com"]', '[{"url":"https://example.com","x":1}]', '[{"url":5}]', 'null']) {
      expect((await fails(createWithLinksJson(bad))).message, bad).toBe('links_invalid');
    }
  });

  it('資料表約束也擋，即使繞過函式', async () => {
    const e = await createEvent(c, w.alice, w.project);
    for (const sql of [
      `update public.events set links = '[{"url":"javascript:alert(1)"}]' where id = $1`,
      `update public.events set status_basic = 'x' where id = $1`,
      `update public.events set due_date = event_date - 1 where id = $1`,
    ]) {
      await fails(owner(c, sql, [e.id]));
    }
  });

  it('修改期限、狀態、連結會產生新版本且快照含這些欄位；沒變就不產生新版本', async () => {
    const e = await createEvent(c, w.alice, w.project, { due: '2020-02-01', basic: 'todo', agile: 'new' });
    const same = await updateEvent(c, w.alice, e.id, 1, { due: '2020-02-01', basic: 'todo', agile: 'new' });
    expect(same.revision).toBe(1);
    const changed = await updateEvent(c, w.alice, e.id, 1, {
      due: '2020-03-01',
      basic: 'doing',
      agile: 'active',
      links: [{ url: 'https://example.com', title: 't' }],
    });
    expect(changed.revision).toBe(2);
    const snap = (revision: number) =>
      as(c, w.bob, () =>
        c.query<{ snapshot: Record<string, unknown> }>(`select snapshot from public.event_revisions where event_id = $1 and revision = $2`, [e.id, revision]),
      );
    expect((await snap(2)).rows[0]!.snapshot).toMatchObject({
      due_date: '2020-03-01',
      status_basic: 'doing',
      status_agile: 'active',
      links: [{ url: 'https://example.com', title: 't' }],
    });
    expect((await snap(1)).rows[0]!.snapshot).toMatchObject({ due_date: '2020-02-01', status_basic: 'todo', status_agile: 'new' });
  });

  it('別人（含管理者）不能改我的期限與狀態', async () => {
    const e = await createEvent(c, w.alice, w.project, { basic: 'todo', agile: 'new' });
    for (const who of [w.bob, w.admin]) {
      const f = await fails(updateEvent(c, who, e.id, 1, { basic: 'done', agile: 'closed' }));
      expect(f.code).toBe('PB403');
    }
  });

  it('匯入：舊格式照舊可用並補預設，新欄位會寫入並驗證', async () => {
    const run = (rows: unknown[]) =>
      as(c, w.alice, () => c.query(`select public.import_events($1::uuid, $2::jsonb) as r`, [w.project, JSON.stringify(rows)]));
    await run([{ event_date: '2020-01-02', what: '舊格式', result: '', motivation: '', category: '', tags: [] }]);
    await run([
      {
        event_date: '2020-01-03',
        what: '新格式',
        result: '',
        motivation: '',
        category: '',
        tags: [],
        due_date: '2999-01-01',
        status_basic: 'doing',
        status_agile: 'active',
        links: [{ url: 'https://example.com', title: 'a' }],
      },
    ]);
    const r = await as(c, w.alice, () =>
      c.query<{ what: string; due_date: string | null; status_basic: string; status_agile: string; links: unknown[] }>(
        `select what, due_date::text, status_basic, status_agile, links from public.events where user_id = $1 order by event_date`,
        [w.alice],
      ),
    );
    expect(r.rows[0]).toMatchObject({ what: '舊格式', due_date: null, status_basic: 'done', status_agile: 'closed', links: [] });
    expect(r.rows[1]).toMatchObject({ what: '新格式', due_date: '2999-01-01', status_basic: 'doing', status_agile: 'active' });
    const cases: [Record<string, unknown>, string][] = [
      [{ status_basic: 'x' }, 'status_basic_invalid'],
      [{ links: [{ url: 'javascript:1' }] }, 'links_invalid'],
      [{ due_date: '2019-01-01' }, 'due_before_start'],
      [{ due_date: '不是日期' }, 'invalid_due_date'],
    ];
    for (const [bad, key] of cases) {
      const f = await fails(run([{ event_date: '2020-01-04', what: 'x', result: '', motivation: '', category: '', tags: [], ...bad }]));
      expect(f.message).toBe('import_invalid');
      expect(f.detail ?? '').toContain(key);
    }
  });
});
