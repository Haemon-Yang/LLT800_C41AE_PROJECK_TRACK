-- 階段 3：管理者在畫面上建立帳號。
--
-- 建立「登入身分」（auth.users）需要高權限金鑰，不能在前端做，由 Edge Function `create-user` 代為執行
-- （backend/supabase/functions/create-user）。這個檔案只提供資料庫端的兩個檢查點，規則仍在資料庫：
--   admin_assert_can_create_account()      函式動手前先確認呼叫者是已核准的管理者。
--   admin_finalize_created_account(uuid)   帳號建好後，把剛建立的待核准帳號設為已核准，並寫稽核紀錄。
-- 兩個函式都以呼叫者本人的身分執行（Edge Function 轉送使用者的登入憑證），所以 actor 是真正的管理者。
-- 整檔在同一個交易內，失敗時全部回復；可重複執行。

begin;

create or replace function public.admin_assert_can_create_account() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
end
$$;

-- 只能核准「剛建立」的待核准帳號（10 分鐘內），避免被當成一般核准的替代入口。
create or replace function public.admin_finalize_created_account(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_admin();
  v_row   public.profiles;
begin
  select * into v_row from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  if v_row.status <> 'pending' or v_row.created_at < now() - interval '10 minutes' then
    raise exception 'invalid_state' using errcode = 'PB422';
  end if;
  update public.profiles
  set status = 'approved', approved_at = now(), approved_by = v_actor
  where id = p_user_id;
  perform private.write_audit('account.create', 'profile', p_user_id::text, '{}'::jsonb);
end
$$;

revoke execute on function public.admin_assert_can_create_account() from public, anon;
revoke execute on function public.admin_finalize_created_account(uuid) from public, anon;
grant execute on function public.admin_assert_can_create_account() to authenticated;
grant execute on function public.admin_finalize_created_account(uuid) to authenticated;

commit;
