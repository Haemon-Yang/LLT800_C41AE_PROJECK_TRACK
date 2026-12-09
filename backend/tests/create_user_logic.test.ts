import { describe, expect, it } from 'vitest';
import { generatePassword, parseInput } from '../supabase/functions/create-user/logic.ts';
import { parseResetInput } from '../supabase/functions/reset-password/logic.ts';
import { parseRemoveInput } from '../supabase/functions/remove-account/logic.ts';

describe('create-user 輸入檢查', () => {
  it('接受正常的 email，轉小寫並去除前後空白', () => {
    expect(parseInput({ email: '  Alice@Wiwynn.com ' })).toEqual({ email: 'alice@wiwynn.com', displayName: null, password: null });
  });
  it('可自行指定密碼：原樣保留（不去空白），空白、過長（超過 72 位元組）、非字串都拒絕', () => {
    expect(parseInput({ email: 'a@b.co', password: ' Abc 123 ' })?.password).toBe(' Abc 123 ');
    expect(parseInput({ email: 'a@b.co', password: null })?.password).toBeNull();
    expect(parseInput({ email: 'a@b.co', password: '   ' })).toBeNull();
    expect(parseInput({ email: 'a@b.co', password: '' })).toBeNull();
    expect(parseInput({ email: 'a@b.co', password: 'x'.repeat(73) })).toBeNull();
    expect(parseInput({ email: 'a@b.co', password: 'x'.repeat(72) })).not.toBeNull();
    expect(parseInput({ email: 'a@b.co', password: '密'.repeat(25) })).toBeNull();
    expect(parseInput({ email: 'a@b.co', password: 12345678 })).toBeNull();
  });
  it('顯示名稱可有可無，空白視為沒有', () => {
    expect(parseInput({ email: 'a@b.co', display_name: ' Alice ' })?.displayName).toBe('Alice');
    expect(parseInput({ email: 'a@b.co', display_name: '   ' })?.displayName).toBeNull();
    expect(parseInput({ email: 'a@b.co', display_name: null })?.displayName).toBeNull();
  });
  it('拒絕格式不對的內容', () => {
    for (const body of [null, [], 'x', {}, { email: 1 }, { email: '' }, { email: 'a' }, { email: 'a@b' }, { email: 'a@@b.co' }, { email: 'a b@c.co' }, { email: '@b.co' }, { email: 'a@.co' }, { email: 'a@b..co' }]) {
      expect(parseInput(body), JSON.stringify(body)).toBeNull();
    }
  });
  it('拒絕過長的 email 與名稱，名稱不是字串也拒絕', () => {
    expect(parseInput({ email: `${'a'.repeat(250)}@b.co` })).toBeNull();
    expect(parseInput({ email: 'a@b.co', display_name: 'x'.repeat(51) })).toBeNull();
    expect(parseInput({ email: 'a@b.co', display_name: 5 })).toBeNull();
  });
});

describe('初始密碼', () => {
  it('長度 20，且每一類字元至少一個，不含容易看錯的字元', () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generatePassword();
      expect(password).toHaveLength(20);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/[!@#$%^&*\-_=+]/);
      expect(password).not.toMatch(/[01OlI]/);
    }
  });
  it('每次都不同', () => {
    const set = new Set(Array.from({ length: 200 }, () => generatePassword()));
    expect(set.size).toBe(200);
  });
  it('亂數取樣沒有明顯偏差：每個位置都能出現多種字元', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) seen.add(generatePassword()[0]);
    expect(seen.size).toBeGreaterThan(20);
  });
});

describe('reset-password 輸入檢查', () => {
  const id = '8b34dcdd-9df1-4c10-850a-b3277c653040';
  it('接受 uuid，密碼可不給（隨機）或自行指定', () => {
    expect(parseResetInput({ user_id: id })).toEqual({ userId: id, password: null });
    expect(parseResetInput({ user_id: id.toUpperCase(), password: 'Abc!12345' })).toEqual({ userId: id, password: 'Abc!12345' });
  });
  it('拒絕不是 uuid、缺欄位、不合格的密碼', () => {
    for (const body of [null, [], 'x', {}, { user_id: 5 }, { user_id: 'abc' }, { user_id: `${id}x` }, { user_id: id, password: '  ' }, { user_id: id, password: 'x'.repeat(73) }, { user_id: id, password: 7 }]) {
      expect(parseResetInput(body), JSON.stringify(body)).toBeNull();
    }
  });
});

describe('remove-account 輸入檢查', () => {
  const id = '8b34dcdd-9df1-4c10-850a-b3277c653040';
  it('接受 uuid（大小寫不拘），拒絕其他', () => {
    expect(parseRemoveInput({ user_id: id })).toEqual({ userId: id });
    expect(parseRemoveInput({ user_id: id.toUpperCase() })).toEqual({ userId: id });
    for (const body of [null, [], 'x', {}, { user_id: 5 }, { user_id: 'abc' }, { user_id: `${id}x` }]) {
      expect(parseRemoveInput(body), JSON.stringify(body)).toBeNull();
    }
  });
});
