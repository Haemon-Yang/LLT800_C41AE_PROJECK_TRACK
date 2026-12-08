// 管理者替使用者重設密碼（使用者忘記密碼時；沒有寄信，所以由管理者處理）。
//
// 規則（權限在資料庫，這裡只是代為執行）：
//   1. 呼叫者必須帶有效登入憑證。
//   2. 先呼叫資料庫的 admin_assert_can_reset_password：不是已核准的管理者、對象不存在、或對象是自己，一律拒絕。
//   3. 新密碼：管理者沒指定就隨機產生並只回傳這一次；指定的不回傳。兩種都不記錄、不儲存。
//   4. 改完呼叫 admin_record_password_reset 寫稽核紀錄（不含密碼）。
//   5. 失敗只回傳分類，不回傳底層服務的原始訊息。
// 已知限制：Supabase 的管理者登出需要「對方的 access token」，管理者拿不到；
//   所以重設密碼不會讓對方既有的登入立刻失效。需要立刻切斷時，先在帳號清單把帳號「停用」（資料庫立刻拒絕所有存取）。
// 注意：不要在這個檔案裡 console.log 任何請求內容或密碼。

import { withSupabase } from 'npm:@supabase/server@1';
import { generatePassword } from '../_shared/password.ts';
import { parseResetInput } from './logic.ts';

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status });

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json(422, { error: 'invalid_input' });
    }
    const input = parseResetInput(body);
    if (!input) return json(422, { error: 'invalid_input' });

    const gate = await ctx.supabase.rpc('admin_assert_can_reset_password', { p_user_id: input.userId });
    if (gate.error) return json(gate.error.code === 'PB404' ? 404 : 403, { error: gate.error.code === 'PB404' ? 'not_found' : 'forbidden' });

    const password = input.password ?? generatePassword();
    const updated = await ctx.supabaseAdmin.auth.admin.updateUserById(input.userId, { password });
    if (updated.error) {
      // 呼叫者已確認是管理者，所以可以告訴他具體原因。
      const failure = updated.error as { code?: string; reasons?: unknown };
      const reason = failure.code === 'weak_password' ? 'weak_password' : failure.code === 'same_password' ? 'same_password' : 'other';
      const reasons = Array.isArray(failure.reasons) ? failure.reasons.filter((r) => typeof r === 'string') : [];
      return json(422, { error: 'reset_failed', reason, reasons });
    }

    // 稽核寫入失敗時密碼已經改了：照常回傳結果，避免新密碼遺失；由 recorded 告訴畫面。
    const recorded = await ctx.supabase.rpc('admin_record_password_reset', { p_user_id: input.userId });
    return json(200, { password: input.password ? null : password, recorded: !recorded.error });
  }),
};
