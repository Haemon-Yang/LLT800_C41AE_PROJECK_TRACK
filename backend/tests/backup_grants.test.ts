// 備份腳本以 service_role 讀資料：確認讀得到每張表，且沒有被順便給寫入權限。

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { connect } from './helpers';

const TABLES = ['profiles', 'projects', 'project_members', 'categories', 'tags', 'events', 'event_tags', 'event_revisions', 'audit_log'];

let c: pg.Client;
beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});

describe('service_role 備份讀取權限', () => {
  it.each(TABLES)('可讀取 %s', async (table) => {
    const r = await c.query('select has_table_privilege($1, $2, $3) as ok', ['service_role', `public.${table}`, 'SELECT']);
    expect(r.rows[0].ok).toBe(true);
  });

  it.each(TABLES)('沒有 %s 的新增、修改、刪除權限', async (table) => {
    for (const priv of ['INSERT', 'UPDATE', 'DELETE']) {
      const r = await c.query('select has_table_privilege($1, $2, $3) as ok', ['service_role', `public.${table}`, priv]);
      expect(r.rows[0].ok, `${table} ${priv}`).toBe(false);
    }
  });
});
