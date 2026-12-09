// 管理者移除帳號（匿名化移除）：刪除登入身分，profile 與事件、歷史、稽核全部保留。
//
// 規則（權限在資料庫，這裡只是代為執行）：
//   1. 呼叫者必須帶有效登入憑證。
//   2. 先呼叫 admin_assert_can_remove_account：不是已核准的管理者、對象是自己、不存在、
//      還沒停用、或已經移除，一律拒絕。
//   3. 以高權限金鑰刪除登入身分；對象已經不存在視為成功（讓失敗後可以重試）。
//   4. 再呼叫 admin_finish_remove_account：email 換成占位值、移出所有 project、寫稽核。
//   5. 失敗只回傳分類，不回傳底層服務的原始訊息。
// 注意：不要在這個檔案裡 console.log 任何請求內容。

import { withSupabase } from 'npm:@supabase/server@1';
import { parseRemoveInput } from './logic.ts';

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
    const input = parseRemoveInput(body);
    if (!input) return json(422, { error: 'invalid_input' });

    const gate = await ctx.supabase.rpc('admin_assert_can_remove_account', { p_user_id: input.userId });
    if (gate.error) {
      if (gate.error.code === 'PB404') return json(404, { error: 'not_found' });
      if (gate.error.code === 'PB422') {
        // 呼叫者已確認是管理者，可以說明原因。
        return json(422, { error: gate.error.message === 'already_removed' ? 'already_removed' : 'not_disabled' });
      }
      return json(403, { error: 'forbidden' });
    }

    const deleted = await ctx.supabaseAdmin.auth.admin.deleteUser(input.userId);
    if (deleted.error && (deleted.error as { code?: string }).code !== 'user_not_found') {
      return json(502, { error: 'delete_failed' });
    }

    const finished = await ctx.supabase.rpc('admin_finish_remove_account', { p_user_id: input.userId });
    if (finished.error) return json(500, { error: 'finish_failed' });
    return json(200, { removed: true });
  }),
};
