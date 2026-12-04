// 完成標準 3：用沒有登入的身分直接呼叫 API，什麼都讀不到。
// 這條走真正的 REST API（只帶公開的 publishable key），不是資料庫連線。
// 需要 SUPABASE_URL 與 SUPABASE_PUBLISHABLE_KEY；沒設定時整個檔案跳過，結果會顯示「skipped」，
// 不可當成通過。

import { describe, expect, it } from 'vitest';
import { loadEnv } from './helpers';

loadEnv();
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const configured = Boolean(url && key);

const TABLES = ['profiles', 'projects', 'project_members', 'categories', 'tags', 'events', 'event_tags', 'event_revisions', 'audit_log'];

describe.skipIf(!configured)('未登入直接呼叫 REST API', () => {
  it.each(TABLES)('讀 %s 讀不到任何資料', async (table) => {
    const response = await fetch(`${url}/rest/v1/${table}?select=*`, { headers: { apikey: key! } });
    const body: unknown = await response.json().catch(() => null);
    // 被拒絕（401 或 403），或成功但完全是空的；不可以拿到任何資料列。
    if (response.ok) expect(body).toEqual([]);
    else expect([401, 403]).toContain(response.status);
  });

  it('未登入不能呼叫函式', async () => {
    const response = await fetch(`${url}/rest/v1/rpc/create_event`, {
      method: 'POST',
      headers: { apikey: key!, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.ok).toBe(false);
    expect([401, 403, 404]).toContain(response.status);
  });

  it('未登入不能寫入', async () => {
    const response = await fetch(`${url}/rest/v1/events`, {
      method: 'POST',
      headers: { apikey: key!, 'content-type': 'application/json' },
      body: JSON.stringify({ what: 'x' }),
    });
    expect(response.ok).toBe(false);
  });
});
