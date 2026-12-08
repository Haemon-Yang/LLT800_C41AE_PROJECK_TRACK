-- 階段 3：管理者替使用者重設密碼（沒有寄信，所以忘記密碼由管理者處理）。
--
-- 改密碼需要高權限金鑰，由 Edge Function `reset-password` 代為執行（backend/supabase/functions/reset-password）。
-- 這個檔案提供資料庫端的兩個檢查點，規則仍在資料庫：
--   admin_assert_can_reset_password(uuid)  動手前確認：呼叫者是已核准的管理者、對象存在、對象不是自己。
--   admin_record_password_reset(uuid)      改完後寫稽核紀錄 account.password_reset（不含密碼）。
-- 管理者不能用這個功能改自己的密碼（與核准、停用、改角色一致；自己改密碼是另一個功能）。
-- 兩個函式都以呼叫者本人的身分執行（Edge Function 轉送使用者的登入憑證）。
-- 整檔在同一個交易內，失敗時全部回復；可重複執行。

begin;

create or replace function public.admin_assert_can_reset_password(p_user_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_admin();
begin
  if p_user_id = v_actor then
    raise exception 'cannot_target_self' using errcode = 'PB403';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
end
$$;

create or replace function public.admin_record_password_reset(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.admin_assert_can_reset_password(p_user_id);
  perform private.write_audit('account.password_reset', 'profile', p_user_id::text, '{}'::jsonb);
end
$$;

revoke execute on function public.admin_assert_can_reset_password(uuid) from public, anon;
revoke execute on function public.admin_record_password_reset(uuid) from public, anon;
grant execute on function public.admin_assert_can_reset_password(uuid) to authenticated;
grant execute on function public.admin_record_password_reset(uuid) to authenticated;

commit;
