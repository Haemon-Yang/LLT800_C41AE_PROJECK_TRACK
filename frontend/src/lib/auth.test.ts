import { describe, expect, it } from 'vitest';
import { AUTH_MESSAGES, validateSignIn } from './auth';

describe('validateSignIn', () => {
  it('缺欄位與通過', () => {
    expect(validateSignIn('', 'x')).toBe('required');
    expect(validateSignIn('  ', 'x')).toBe('required');
    expect(validateSignIn('a@b.c', '')).toBe('required');
    expect(validateSignIn('a@b.c', 'x')).toBeNull();
  });
});

describe('通用訊息', () => {
  it('不提網域、密碼規則或帳號是否存在', () => {
    const all = Object.values(AUTH_MESSAGES).join('|').toLowerCase();
    for (const word of ['網域', 'domain', 'wiwynn', '公司', '長度', '至少', '不存在', '密碼錯誤', '已註冊', '已存在']) {
      expect(all).not.toContain(word);
    }
  });
});
