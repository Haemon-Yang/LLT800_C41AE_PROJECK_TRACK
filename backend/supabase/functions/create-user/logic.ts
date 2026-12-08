// create-user 的純邏輯：輸入檢查。不依賴 Deno 或 Supabase，所以能用 vitest 測（backend/tests/create_user_logic.test.ts）。
// 密碼的產生與格式檢查在 ../_shared/password.ts（與 reset-password 共用）。

import { parseChosenPassword } from '../_shared/password.ts';

export { generatePassword } from '../_shared/password.ts';

export interface CreateUserInput {
  email: string;
  displayName: string | null;
  /** 管理者自己指定的初始密碼；null 表示由伺服器隨機產生。密碼規則（最短長度、組成）由 Supabase Auth 強制。 */
  password: string | null;
}

const MAX_EMAIL = 254;
const MAX_NAME = 50;

/** 只做格式檢查：email 剛好一個 @、前後與網域都不是空的。網域規則由 Auth 的 Before User Created hook 強制。 */
export function parseInput(body: unknown): CreateUserInput | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { email, display_name: name, password } = body as { email?: unknown; display_name?: unknown; password?: unknown };
  if (typeof email !== 'string') return null;
  const mail = email.trim().toLowerCase();
  if (mail.length === 0 || mail.length > MAX_EMAIL) return null;
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(mail)) return null;

  let displayName: string | null = null;
  if (name !== undefined && name !== null) {
    if (typeof name !== 'string') return null;
    const trimmed = name.trim();
    if (trimmed.length > MAX_NAME) return null;
    displayName = trimmed === '' ? null : trimmed;
  }
  const chosen = parseChosenPassword(password);
  if (!chosen.ok) return null;
  return { email: mail, displayName, password: chosen.value };
}
