-- 階段 3：註冊的 email 網域檢查（Auth 的 Before User Created hook）。
--
-- 這個函式要在 Supabase 後台 Authentication > Auth Hooks 手動啟用，遷移檔無法替你啟用。
-- 允許的網域放在 private.app_settings 的 signup_email_domains（逗號分隔），由 backend/config/settings.json 同步。
-- 沒有設定或設定是空的時候，一律拒絕（寧可擋掉，不要放行）。
-- 拒絕訊息是通用文字，不提網域、不提規則。
-- 整檔在同一個交易內，失敗時全部回復；可重複執行。

begin;

insert into private.app_settings (key, value) values ('signup_email_domains', '')
on conflict (key) do nothing;

create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_email   text := lower(btrim(coalesce(event->'user'->>'email', '')));
  v_domain  text;
  v_allowed text[];
begin
  -- 只接受剛好一個 @、前後都不是空的地址；網域必須與允許清單其中一項完全相同（不含子網域）。
  if length(v_email) - length(replace(v_email, '@', '')) = 1
     and split_part(v_email, '@', 1) <> ''
     and split_part(v_email, '@', 2) <> '' then
    v_domain := split_part(v_email, '@', 2);
    select coalesce(array_agg(btrim(d)) filter (where btrim(d) <> ''), '{}')
      into v_allowed
      from unnest(string_to_array(lower(coalesce(private.setting('signup_email_domains'), '')), ',')) as d;
    if v_domain = any (v_allowed) then
      return '{}'::jsonb;
    end if;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object('http_code', 403, 'message', 'Unable to create the account.')
  );
end;
$$;

-- 只有 Auth 服務能呼叫，API 使用者不能。
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

commit;
