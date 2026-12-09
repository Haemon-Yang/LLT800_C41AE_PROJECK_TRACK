// remove-account 的純邏輯：輸入檢查。不依賴 Deno 或 Supabase，所以能用 vitest 測。

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRemoveInput(body: unknown): { userId: string } | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { user_id: userId } = body as { user_id?: unknown };
  if (typeof userId !== 'string' || !UUID.test(userId)) return null;
  return { userId: userId.toLowerCase() };
}
