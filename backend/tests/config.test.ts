import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 純 JS 工具，沒有型別宣告
import { validate } from '../tools/config.mjs';

const ok = { import_max_rows: 1000, future_days_allowed: 0, signup_email_domains: ['example.com'] };

describe('backend/config/settings.json', () => {
  it('目前的設定檔通過驗證', () => {
    const settings = JSON.parse(readFileSync(new URL('../config/settings.json', import.meta.url), 'utf8'));
    expect(validate(settings)).toEqual([]);
  });

  it('拒絕不認得的名稱、非整數與超出範圍的值', () => {
    expect(validate({ ...ok, typo: 1 })).toEqual(['不認得的設定：typo']);
    expect(validate({ ...ok, import_max_rows: 0 })).toHaveLength(1);
    expect(validate({ ...ok, import_max_rows: 10.5 })).toHaveLength(1);
    expect(validate({ ...ok, import_max_rows: '1000' })).toHaveLength(1);
    expect(validate({ ...ok, future_days_allowed: 99 })).toHaveLength(1);
    expect(validate({ import_max_rows: 1000, signup_email_domains: ['example.com'] })).toHaveLength(1);
  });

  it('註冊網域必須是非空的小寫網域陣列', () => {
    expect(validate(ok)).toEqual([]);
    expect(validate({ ...ok, signup_email_domains: [] })).toHaveLength(1);
    expect(validate({ ...ok, signup_email_domains: 'example.com' })).toHaveLength(1);
    expect(validate({ ...ok, signup_email_domains: ['Example.com'] })).toHaveLength(1);
    expect(validate({ ...ok, signup_email_domains: ['@example.com'] })).toHaveLength(1);
    expect(validate({ ...ok, signup_email_domains: ['example'] })).toHaveLength(1);
    expect(validate({ ...ok, signup_email_domains: ['a.com,b.com'] })).toHaveLength(1);
    const { signup_email_domains: _omit, ...without } = ok;
    expect(validate(without)).toHaveLength(1);
  });
});
