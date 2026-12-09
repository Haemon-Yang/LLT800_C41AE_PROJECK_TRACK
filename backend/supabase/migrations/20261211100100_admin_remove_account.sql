-- 管理者移除帳號（匿名化移除）。
--
-- 規則（決定於 2026-12-11）：
--   * 只能移除「已停用」的帳號；先停用才能移除，避免誤按。
--   * 登入身分（auth.users）永久刪除，由 Edge Function `remove-account` 以高權限金鑰代為執行。
--   * profile 保留：email 換成不可用的占位值、記錄移除時間，顯示名稱保留，
--     所以事件、修改歷史、稽核紀錄仍看得出是誰做的。
--   * 從所有 project 移出（也同時移除 lead 標記）。事件、指派紀錄全部保留，不能被刪。
--   * 移除後不能再啟用或核准。
-- 這個檔案提供資料庫端的檢查點，規則仍在資料庫：
--   admin_assert_can_remove_account(uuid)  動手前確認。
--   admin_finish_remove_account(uuid)      刪除登入身分後呼叫：匿名化、移出 project、寫稽核。
-- 兩個函式都以呼叫者本人的身分執行（Edge Function 轉送使用者的登入憑證）。
-- profiles.id 原本有外鍵指向 auth.users 並連帶刪除；那會讓「刪登入身分」同時刪掉 profile
-- 而被事件的外鍵擋下，所以移除這個外鍵。profile 才是系統內的身分紀錄，登入身分只是它的登入方式。
-- 整檔在同一個交易內，失敗時全部回復；可重複執行。

begin;

alter table public.profiles add column if not exists removed_at timestamptz;
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- 已移除的帳號不能再被啟用或核准。
create or replace function public.admin_set_account_status(p_user_id uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_admin();
  v_old   public.profiles;
begin
  if p_status not in ('approved', 'disabled') then
    raise exception 'invalid_status' using errcode = 'PB422';
  end if;
  if p_user_id = v_actor then
    raise exception 'cannot_target_self' using errcode = 'PB403';
  end if;
  select * into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  if v_old.removed_at is not null then
    raise exception 'account_removed' using errcode = 'PB422';
  end if;
  if v_old.status = p_status then
    return;
  end if;
  update public.profiles
  set status = p_status,
      approved_at = case when p_status = 'approved' and v_old.status = 'pending' then now() else approved_at end,
      approved_by = case when p_status = 'approved' and v_old.status = 'pending' then v_actor else approved_by end
  where id = p_user_id;
end
$$;

create or replace function public.admin_assert_can_remove_account(p_user_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor  uuid := private.require_admin();
  v_target public.profiles;
begin
  if p_user_id = v_actor then
    raise exception 'cannot_target_self' using errcode = 'PB403';
  end if;
  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  if v_target.removed_at is not null then
    raise exception 'already_removed' using errcode = 'PB422';
  end if;
  if v_target.status <> 'disabled' then
    raise exception 'not_disabled' using errcode = 'PB422';
  end if;
end
$$;

create or replace function public.admin_finish_remove_account(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_events integer;
begin
  perform public.admin_assert_can_remove_account(p_user_id);
  select count(*) into v_events from public.events where user_id = p_user_id or assignee_id = p_user_id;
  update public.profiles
  set email = 'removed-' || p_user_id::text || '@removed.invalid',
      removed_at = now()
  where id = p_user_id;
  delete from public.project_members where user_id = p_user_id;
  -- 稽核只記數量，不含 email 與事件內文。
  perform private.write_audit('account.remove', 'profile', p_user_id::text, jsonb_build_object('events_kept', v_events));
end
$$;

-- 成員名單：除了已核准的成員，也列出「已移除、但在這個 project 留有事件」的人，
-- 讓他們的事件仍顯示原本的名字（is_removed = true；不是成員，不能被指派）。
drop function if exists public.list_project_members(uuid);
create function public.list_project_members(p_project_id uuid)
returns table (id uuid, display_name text, is_lead boolean, is_removed boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
begin
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return query
    select p.id, p.display_name, m.is_lead, false
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    where m.project_id = p_project_id and p.status = 'approved'
    union all
    select p.id, p.display_name, false, true
    from public.profiles p
    where p.removed_at is not null
      and exists (
        select 1 from public.events e
        where e.project_id = p_project_id and (e.user_id = p.id or e.assignee_id = p.id)
      )
    order by 2, 1;
end
$$;

revoke execute on function public.list_project_members(uuid) from public, anon;
grant execute on function public.list_project_members(uuid) to authenticated;
revoke execute on function public.admin_assert_can_remove_account(uuid) from public, anon;
revoke execute on function public.admin_finish_remove_account(uuid) from public, anon;
grant execute on function public.admin_assert_can_remove_account(uuid) to authenticated;
grant execute on function public.admin_finish_remove_account(uuid) to authenticated;

commit;
