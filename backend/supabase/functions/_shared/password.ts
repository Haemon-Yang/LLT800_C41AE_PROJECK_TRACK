// create-user 與 reset-password 共用：初始密碼的產生與管理者自訂密碼的格式檢查。
// 不依賴 Deno 或 Supabase，所以能用 vitest 測（backend/tests/create_user_logic.test.ts）。
// 密碼只在記憶體中處理：不記錄、不儲存。

/** bcrypt 只看前 72 位元組，超過的部分會被忽略，所以直接拒絕。 */
const MAX_PASSWORD_BYTES = 72;

export type ChosenPassword = { ok: true; value: string | null } | { ok: false };

/**
 * 管理者自己指定的密碼。沒給（undefined 或 null）表示由伺服器隨機產生。
 * 只做格式檢查；最短長度與組成由 Supabase Auth 強制。
 */
export function parseChosenPassword(password: unknown): ChosenPassword {
  if (password === undefined || password === null) return { ok: true, value: null };
  if (typeof password !== 'string' || password.trim() === '') return { ok: false };
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return { ok: false };
  return { ok: true, value: password };
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGIT = '23456789';
const SYMBOL = '!@#$%^&*-_=+';
const PASSWORD_LENGTH = 20;

/** 0 到 max-1 的均勻亂數（拒絕取樣，避免取餘數的偏差）。 */
function randomIndex(max: number, fill: (buffer: Uint32Array) => void): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    fill(buffer);
    if (buffer[0] < limit) return buffer[0] % max;
  }
}

/**
 * 隨機初始密碼：每一類字元至少一個（相容常見的密碼組成要求），不含容易看錯的字元（0 O 1 l I）。
 * 只用密碼學等級的亂數。由呼叫端只回傳一次。
 */
export function generatePassword(fill: (buffer: Uint32Array) => void = (buffer) => crypto.getRandomValues(buffer)): string {
  const pick = (set: string) => set[randomIndex(set.length, fill)];
  const all = LOWER + UPPER + DIGIT + SYMBOL;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGIT), pick(SYMBOL)];
  while (chars.length < PASSWORD_LENGTH) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1, fill);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
