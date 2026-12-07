// 註冊的 email 網域檢查（Before User Created hook 的資料庫函式）。
// 在真實資料庫上執行。連線身分（postgres）不能切成 supabase_auth_admin，所以判斷邏輯以擁有者呼叫，
// 另以 has_function_privilege 驗證只有 supabase_auth_admin 有執行權限。
// 每個測試在交易內設定允許網域，結束就 ROLLBACK，不改動資料庫現有設定。
// 這只證明函式的判斷；hook 是否已在後台啟用、Auth 是否真的呼叫它，要另外實測（見 docs/project_rules.md）。

import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connect, fails } from './helpers';

let c: pg.Client;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query('begin');
});
afterEach(async () => {
  await c.query('rollback');
});

async function setDomains(value: string | null): Promise<void> {
  if (value === null) {
    await c.query(`delete from private.app_settings where key = 'signup_email_domains'`);
  } else {
    await c.query(
      `insert into private.app_settings (key, value) values ('signup_email_domains', $1)
       on conflict (key) do update set value = excluded.value`,
      [value],
    );
  }
}

async function hook(email: unknown): Promise<{ allowed: boolean; result: unknown }> {
  const r = await c.query<{ r: unknown }>(`select public.hook_before_user_created($1::jsonb) as r`, [
    JSON.stringify({ user: { email } }),
  ]);
  const result = r.rows[0]!.r as Record<string, unknown>;
  return { allowed: !('error' in result), result };
}

describe('註冊網域檢查', () => {
  it('允許清單內的網域通過（不分大小寫、前後空白）', async () => {
    await setDomains('example.com');
    expect((await hook('someone@example.com')).allowed).toBe(true);
    expect((await hook('Someone@EXAMPLE.com')).allowed).toBe(true);
    expect((await hook('  someone@example.com ')).allowed).toBe(true);
  });

  it('清單可有多個網域', async () => {
    await setDomains('example.com, example.org');
    expect((await hook('a@example.org')).allowed).toBe(true);
    expect((await hook('a@example.net')).allowed).toBe(false);
  });

  it('其他網域被擋下', async () => {
    await setDomains('example.com');
    for (const email of ['a@gmail.com', 'a@example.org', 'a@mail.example.com', 'a@example.com.evil.com', 'a@evilexample.com']) {
      expect((await hook(email)).allowed, email).toBe(false);
    }
  });

  it('偽裝與格式不符的地址被擋下', async () => {
    await setDomains('example.com');
    for (const email of [
      'a@example.com@evil.com',
      'a@evil.com@example.com',
      'example.com',
      '@example.com',
      'a@',
      '',
      '   ',
      null,
      undefined,
      12345,
    ]) {
      expect((await hook(email)).allowed, String(email)).toBe(false);
    }
  });

  it('沒有 email 欄位（例如電話註冊）被擋下', async () => {
    await setDomains('example.com');
    const r = await c.query<{ r: Record<string, unknown> }>(`select public.hook_before_user_created('{"user":{}}'::jsonb) as r`);
    expect('error' in r.rows[0]!.r).toBe(true);
  });

  it('設定缺少、空白或只有分隔符號時一律拒絕', async () => {
    for (const value of [null, '', '  ', ',', ' , ']) {
      await setDomains(value);
      expect((await hook('a@example.com')).allowed, String(value)).toBe(false);
    }
  });

  it('拒絕訊息是通用文字，不含網域或規則', async () => {
    await setDomains('example.com');
    const { result } = await hook('a@gmail.com');
    const text = JSON.stringify(result).toLowerCase();
    expect(text).not.toContain('example');
    expect(text).not.toContain('domain');
    expect(text).not.toContain('company');
    expect(text).not.toContain('gmail');
    expect(result).toEqual({ error: { http_code: 403, message: 'Unable to create the account.' } });
  });

  it('只有 supabase_auth_admin 有執行權限', async () => {
    const r = await c.query<{ role: string; ok: boolean }>(
      `select r as role, has_function_privilege(r, 'public.hook_before_user_created(jsonb)', 'execute') as ok
         from unnest(array['supabase_auth_admin','anon','authenticated','public']) as r`,
    );
    const byRole = Object.fromEntries(r.rows.map((x) => [x.role, x.ok]));
    expect(byRole).toEqual({ supabase_auth_admin: true, anon: false, authenticated: false, public: false });
  });

  it('API 使用者（anon、authenticated）不能呼叫這個函式', async () => {
    for (const role of ['anon', 'authenticated']) {
      await c.query('savepoint na');
      await c.query(`set local role ${role}`);
      const failure = await fails(c.query(`select public.hook_before_user_created('{"user":{"email":"a@example.com"}}'::jsonb)`));
      expect(failure.code, role).toBe('42501');
      await c.query('rollback to savepoint na');
      await c.query('reset role');
    }
  });
});
