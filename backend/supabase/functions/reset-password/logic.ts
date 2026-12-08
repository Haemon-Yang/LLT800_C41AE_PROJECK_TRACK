// reset-password 的純邏輯：輸入檢查。不依賴 Deno 或 Supabase，所以能用 vitest 測。

import { parseChosenPassword } from '../_shared/password.ts';

export interface ResetPasswordInput {
  userId: string;
  /** 管理者自己指定的新密碼；null 表示由伺服器隨機產生。 */
  password: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseResetInput(body: unknown): ResetPasswordInput | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { user_id: userId, password } = body as { user_id?: unknown; password?: unknown };
  if (typeof userId !== 'string' || !UUID.test(userId)) return null;
  const chosen = parseChosenPassword(password);
  if (!chosen.ok) return null;
  return { userId: userId.toLowerCase(), password: chosen.value };
}
