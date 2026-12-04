-- 階段 2：RLS 政策與權限。見 docs/permissions_and_audit.md 的權限矩陣。
-- 原則：預設全部拒絕。先收回所有權限，再逐條開放。有政策才讀得到，沒有寫入權限就寫不進去。
-- 未登入（anon）什麼都沒有。高權限服務角色維持預設（給維運腳本用，繞過 RLS，金鑰不進前端）。

-- ---- 收回 ----
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

-- ---- RLS 政策會呼叫的判斷函式 ----
grant usage on schema private to authenticated;
grant execute on function private.is_approved() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_project_member(uuid) to authenticated;

-- ---- profiles ----
-- 本人（待核准、成員、管理者；已停用不行）與管理者可讀。其他成員的名字走 list_project_members。
-- 本人只能改 display_name，role、status 等欄位沒有寫入權限。
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()) and status <> 'disabled');
create policy profiles_select_admin on public.profiles for select to authenticated
  using ((select private.is_admin()));
create policy profiles_update_own_name on public.profiles for update to authenticated
  using (id = (select auth.uid()) and status <> 'disabled')
  with check (id = (select auth.uid()));

-- ---- projects、project_members ----
-- 只讀得到自己所屬的 project 與其成員；管理者可讀全部（管理成員用）。寫入走 admin_* 函式。
grant select on public.projects to authenticated;
grant select on public.project_members to authenticated;

create policy projects_select on public.projects for select to authenticated
  using ((select private.is_admin()) or (select private.is_project_member(id)));
create policy project_members_select on public.project_members for select to authenticated
  using ((select private.is_admin()) or (select private.is_project_member(project_id)));

-- ---- categories ----
grant select on public.categories to authenticated;
grant insert (name, color, sort_order, is_active) on public.categories to authenticated;
grant update (name, color, sort_order, is_active) on public.categories to authenticated;

create policy categories_select on public.categories for select to authenticated
  using ((select private.is_approved()));
create policy categories_insert_admin on public.categories for insert to authenticated
  with check ((select private.is_admin()));
create policy categories_update_admin on public.categories for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---- tags ----
-- 已核准的成員讀得到全部；只能建立、修改、刪除自己的。被事件使用中的 tag 刪不掉（外鍵）。
grant select on public.tags to authenticated;
grant insert (user_id, name) on public.tags to authenticated;
grant update (name) on public.tags to authenticated;
grant delete on public.tags to authenticated;

create policy tags_select on public.tags for select to authenticated
  using ((select private.is_approved()));
create policy tags_insert_own on public.tags for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_approved()));
create policy tags_update_own on public.tags for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_approved()))
  with check (user_id = (select auth.uid()) and (select private.is_approved()));
create policy tags_delete_own on public.tags for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.is_approved()));

-- ---- events ----
-- 讀：project 成員，未刪除的全部人的，已刪除的只有自己的。
-- 寫：沒有任何直接寫入權限，只能走 create_event、update_event、delete_event、restore_event、import_events。
grant select on public.events to authenticated;

create policy events_select on public.events for select to authenticated
  using (
    (select private.is_project_member(project_id))
    and (deleted_at is null or user_id = (select auth.uid()))
  );

-- ---- event_tags、event_revisions ----
-- 能讀到事件就能讀到它的 tag 與修改紀錄（子查詢套用 events 的政策）。沒有任何寫入權限。
grant select on public.event_tags to authenticated;
grant select on public.event_revisions to authenticated;

create policy event_tags_select on public.event_tags for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_tags.event_id));
create policy event_revisions_select on public.event_revisions for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_revisions.event_id));

-- ---- audit_log ----
grant select on public.audit_log to authenticated;

create policy audit_log_select_admin on public.audit_log for select to authenticated
  using ((select private.is_admin()));

-- ---- 函式：只開放給已登入者，函式內部再檢查是否已核准 ----
grant execute on function public.create_event(uuid, date, text, text, text, uuid, text, text[]) to authenticated;
grant execute on function public.update_event(uuid, integer, date, text, text, text, uuid, text, text[]) to authenticated;
grant execute on function public.delete_event(uuid, integer) to authenticated;
grant execute on function public.restore_event(uuid, integer) to authenticated;
grant execute on function public.import_events(uuid, jsonb) to authenticated;
grant execute on function public.list_project_members(uuid) to authenticated;
grant execute on function public.admin_set_account_status(uuid, text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.admin_create_project(text) to authenticated;
grant execute on function public.admin_add_project_member(uuid, uuid) to authenticated;
grant execute on function public.admin_remove_project_member(uuid, uuid) to authenticated;
