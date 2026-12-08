// 管理者在畫面上建立帳號。
//
// 為什麼需要這個函式：建立「登入身分」要用高權限金鑰，這把金鑰不能放前端（前端程式公開）。
// 高權限金鑰只存在 Supabase 平台，由 withSupabase 提供給這個函式，不進 repo、前端或 log。
//
// 規則（權限在資料庫，這裡只是代為執行）：
//   1. 呼叫者必須帶有效登入憑證（verify_jwt 預設開啟）。
//   2. 先呼叫資料庫的 admin_assert_can_create_account，不是已核准的管理者就拒絕。
//   3. 初始密碼：管理者沒指定就由這裡隨機產生，只回傳這一次；指定的不回傳。兩種都不記錄、不儲存。
//   4. 建立後呼叫 admin_finalize_created_account 設為已核准並寫稽核紀錄。
//   5. 失敗訊息一律通用，不回傳底層服務的原始訊息。
// 注意：不要在這個檔案裡 console.log 任何請求內容或密碼。

import { withSupabase } from 'npm:@supabase/server@1';
import { generatePassword, parseInput } from './logic.ts';

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status });

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

    const gate = await ctx.supabase.rpc('admin_assert_can_create_account');
    if (gate.error) return json(403, { error: 'forbidden' });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json(422, { error: 'invalid_input' });
    }
    const input = parseInput(body);
    if (!input) return json(422, { error: 'invalid_input' });

    // 管理者自己指定時用指定的（不回傳、不記錄）；沒指定就隨機產生，並只回傳這一次。
    const password = input.password ?? generatePassword();
    const created = await ctx.supabaseAdmin.auth.admin.createUser({
      email: input.email,
      password,
      email_confirm: true,
      user_metadata: input.displayName ? { display_name: input.displayName } : {},
    });
    if (created.error || !created.data.user) {
      // 呼叫者已確認是管理者，所以可以告訴他具體原因（登入與註冊畫面不可以這樣做）。只回傳分類，不回傳原始訊息。
      const failure = (created.error ?? {}) as { code?: string; status?: number; reasons?: unknown };
      const code = failure.code ?? '';
      const reason =
        code === 'weak_password'
          ? 'weak_password'
          : code === 'email_exists' || code === 'user_already_exists'
            ? 'exists'
            : failure.status === 403
              ? 'rejected'
              : 'other';
      const reasons = Array.isArray(failure.reasons) ? failure.reasons.filter((r) => typeof r === 'string') : [];
      return json(422, { error: 'create_failed', reason, reasons });
    }

    // 設為已核准失敗時帳號仍存在（待核准），管理者可在帳號清單手動核准；密碼照常回傳，避免遺失。
    const done = await ctx.supabase.rpc('admin_finalize_created_account', { p_user_id: created.data.user.id });
    return json(200, {
      id: created.data.user.id,
      email: input.email,
      password: input.password ? null : password,
      approved: !done.error,
    });
  }),
};
