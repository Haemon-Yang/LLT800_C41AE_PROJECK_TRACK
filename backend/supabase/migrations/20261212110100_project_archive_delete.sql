-- 管理者可以封存與刪除 project。
--
-- 封存：project 從所有人的清單消失，成員讀不到也寫不到它的事件、類別、tag；資料全部保留，
--   管理者可以還原。做法是 projects.archived_at 有值，且「是否為成員」的判斷（private.user_is_member）
--   對已封存的 project 一律回傳 false，所以所有走成員判斷的 RLS 與函式一起生效。
--   管理者本人仍可在帳號管理看到已封存的 project（projects 的政策對管理者放行）。
-- 刪除：只能刪除「從來沒有事件」的 project（含已標記刪除的事件也算有事件），因為事件不能被真正刪除。
--   會一併移除它的成員關係、類別與 tag。稽核 project.delete 記錄 project 名稱（名稱不是事件內容）。
-- 兩個動作都只有管理者，且都寫稽核。

begin;

alter table public.projects add column archived_at timestamptz;

create or replace function private.user_is_member(p_user uuid, p_project uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    join public.projects pr on pr.id = m.project_id
    where m.project_id = p_project and m.user_id = p_user
      and p.status = 'approved' and pr.archived_at is null
  )
$$;

create function public.admin_set_project_archived(p_project_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.projects
  set archived_at = case when p_archived then coalesce(archived_at, now()) else null end
  where id = p_project_id;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  perform private.write_audit(
    case when p_archived then 'project.archive' else 'project.restore' end,
    'project', p_project_id::text, '{}'::jsonb
  );
end
$$;

create function public.admin_delete_project(p_project_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
  v_members integer;
begin
  perform private.require_admin();
  select name into v_name from public.projects where id = p_project_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  if exists (select 1 from public.events where project_id = p_project_id) then
    raise exception 'project_not_empty' using errcode = 'PB422';
  end if;
  select count(*) into v_members from public.project_members where project_id = p_project_id;
  delete from public.tags where project_id = p_project_id;
  delete from public.categories where project_id = p_project_id;
  delete from public.project_members where project_id = p_project_id;
  delete from public.projects where id = p_project_id;
  perform private.write_audit(
    'project.delete', 'project', p_project_id::text,
    jsonb_build_object('name', v_name, 'members_removed', v_members)
  );
end
$$;

revoke execute on function public.admin_set_project_archived(uuid, boolean) from public, anon;
revoke execute on function public.admin_delete_project(uuid) from public, anon;
grant execute on function public.admin_set_project_archived(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_project(uuid) to authenticated;

commit;
