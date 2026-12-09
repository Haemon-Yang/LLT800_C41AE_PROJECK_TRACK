-- 階段 B：project lead、指派、全權交付。
-- 規則（docs/requirements.md「指派與工作項目」）：
--   * lead 只能由管理者設定，一個 project 可有多位。
--   * 事件擁有者（user_id）仍是建立它的人；指派時擁有者必須是該 project 的 lead，
--     被指派人（assignee_id）是另一個欄位，必須是同 project 已核准的成員。
--   * 被指派人預設只能改 Basic 狀態；全權交付（full_control）後可改內容、日期、Agile 狀態。
--     指派、改派、收回全權交付只有擁有者（lead）能做。
--   * lead 被移出或停用後，既有紀錄保留，不自動轉移。

-- ================= 欄位 =================

alter table public.project_members add column is_lead boolean not null default false;

alter table public.events
  add column assignee_id   uuid references public.profiles (id),
  add column assigned_date date,
  add column full_control  boolean not null default false;

alter table public.events add constraint events_assignment_consistent check (
  (assignee_id is null and assigned_date is null and not full_control)
  or (assignee_id is not null and assigned_date is not null)
);
create index events_assignee_idx on public.events (assignee_id) where assignee_id is not null;

-- ================= 輔助 =================

create function private.user_is_lead(p_user uuid, p_project uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    where m.project_id = p_project and m.user_id = p_user and m.is_lead and p.status = 'approved'
  )
$$;

-- ================= 修改紀錄的快照 =================

create or replace function private.event_snapshot(e public.events) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'event_date', e.event_date,
    'due_date', e.due_date,
    'status_basic', e.status_basic,
    'status_agile', e.status_agile,
    'what', e.what,
    'result', e.result,
    'motivation', e.motivation,
    'category', coalesce((select c.name from public.categories c where c.id = e.category_id), e.category_custom),
    'links', e.links,
    'assignee_id', e.assignee_id,
    'assigned_date', e.assigned_date,
    'full_control', e.full_control,
    'tags', coalesce(
      (select jsonb_agg(t.name order by lower(t.name), t.name)
       from public.event_tags et join public.tags t on t.id = et.tag_id
       where et.event_id = e.id),
      '[]'::jsonb
    )
  )
$$;

-- ================= 觸發器：指派欄位的檢查 =================
-- 不論從哪個函式寫入都套用：被指派人要是同 project 已核准成員、不是擁有者；
-- 新增指派或改派時，擁有者要是 lead。

create function private.events_check_assignment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.assignee_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then
    return new;
  end if;
  if new.assignee_id = new.user_id or not private.user_is_member(new.assignee_id, new.project_id) then
    raise exception 'assignee_invalid' using errcode = 'PB422';
  end if;
  if not private.user_is_lead(new.user_id, new.project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return new;
end
$$;

create trigger events_check_assignment_trigger before insert or update on public.events
  for each row execute function private.events_check_assignment();

-- ================= 建立事件的核心加上指派 =================

drop function private.create_event_core(uuid, uuid, date, text, text, text, uuid, text, text[], date, text, text, jsonb);
create function private.create_event_core(
  p_actor uuid,
  p_project uuid,
  p_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_custom text,
  p_tags text[],
  p_due date,
  p_basic text,
  p_agile text,
  p_links jsonb,
  p_assignee uuid default null,
  p_assigned_date date default null
) returns public.events
language plpgsql security definer set search_path = ''
as $$
declare
  v_id      uuid := gen_random_uuid();
  v_tag_ids uuid[];
  v_event   public.events;
begin
  v_tag_ids := private.resolve_tag_ids(p_project, p_tags);
  insert into public.event_tags (event_id, tag_id, project_id)
  select v_id, t, p_project from unnest(v_tag_ids) as t;
  insert into public.events (
    id, project_id, user_id, event_date, what, result, motivation, category_id, category_custom,
    due_date, status_basic, status_agile, links, assignee_id, assigned_date
  )
  values (
    v_id, p_project, p_actor, p_date, p_what, coalesce(p_result, ''), coalesce(p_motivation, ''), p_category_id, p_custom,
    p_due, coalesce(p_basic, 'done'), coalesce(p_agile, 'closed'), coalesce(p_links, '[]'::jsonb),
    p_assignee, p_assigned_date
  )
  returning * into v_event;
  return v_event;
end
$$;

-- ================= 管理者：設定 lead =================

create function public.admin_set_project_lead(p_project_id uuid, p_user_id uuid, p_is_lead boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_is_lead is null or not private.user_is_member(p_user_id, p_project_id) then
    raise exception 'not_member' using errcode = 'PB422';
  end if;
  update public.project_members set is_lead = p_is_lead
  where project_id = p_project_id and user_id = p_user_id and is_lead is distinct from p_is_lead;
  if found then
    perform private.write_audit(
      'project.lead_set', 'project', p_project_id::text,
      jsonb_build_object('user_id', p_user_id, 'is_lead', p_is_lead)
    );
  end if;
end
$$;

-- 成員清單多帶 is_lead。
drop function public.list_project_members(uuid);
create function public.list_project_members(p_project_id uuid)
returns table (id uuid, display_name text, is_lead boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
begin
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return query
    select p.id, p.display_name, m.is_lead
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    where m.project_id = p_project_id and p.status = 'approved'
    order by p.display_name, p.id;
end
$$;

-- ================= 指派 =================

-- lead 建立一個指派給別人的事件。擁有者是 lead；開始日與期限規則同一般事件。
create function public.assign_event(
  p_project_id uuid,
  p_assignee_id uuid,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[],
  p_due_date date,
  p_status_basic text,
  p_status_agile text,
  p_links jsonb,
  p_today date default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_event public.events;
begin
  if not private.user_is_lead(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  perform private.set_client_today(p_today);
  v_event := private.create_event_core(
    v_actor, p_project_id, p_event_date, p_what, p_result, p_motivation,
    p_category_id, p_category_custom, p_tag_names,
    p_due_date, coalesce(p_status_basic, 'todo'), coalesce(p_status_agile, 'new'), p_links,
    p_assignee_id, private.today()
  );
  return private.event_json(v_event);
end
$$;

-- 改派：重新記錄指派日，全權交付一併收回。只有擁有者（且仍是 lead）能做。
create function public.reassign_event(
  p_event_id uuid, p_expected_revision integer, p_assignee_id uuid, p_today date default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_event public.events;
begin
  v_event := private.lock_readable_event(v_actor, p_event_id);
  if v_event.user_id <> v_actor then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if v_event.revision <> p_expected_revision then
    raise exception 'version_conflict' using errcode = 'PB409';
  end if;
  if v_event.deleted_at is not null then
    raise exception 'event_deleted' using errcode = 'PB422';
  end if;
  if v_event.assignee_id is null then
    raise exception 'not_assigned' using errcode = 'PB422';
  end if;
  if v_event.assignee_id = p_assignee_id then
    return private.event_json(v_event);
  end if;
  perform private.set_client_today(p_today);
  update public.events
  set assignee_id = p_assignee_id, assigned_date = private.today(), full_control = false,
      updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

-- 全權交付或收回。
create function public.set_event_full_control(p_event_id uuid, p_expected_revision integer, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_event public.events;
begin
  v_event := private.lock_readable_event(v_actor, p_event_id);
  if v_event.user_id <> v_actor then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if v_event.revision <> p_expected_revision then
    raise exception 'version_conflict' using errcode = 'PB409';
  end if;
  if v_event.deleted_at is not null then
    raise exception 'event_deleted' using errcode = 'PB422';
  end if;
  if v_event.assignee_id is null or p_on is null then
    raise exception 'not_assigned' using errcode = 'PB422';
  end if;
  if v_event.full_control = p_on then
    return private.event_json(v_event);
  end if;
  update public.events set full_control = p_on, updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

-- 只改 Basic 狀態：擁有者或被指派人都可以（被指派人預設只有這個權限）。
create function public.set_basic_status(p_event_id uuid, p_expected_revision integer, p_status text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_event public.events;
begin
  v_event := private.lock_readable_event(v_actor, p_event_id);
  if v_event.user_id <> v_actor and v_event.assignee_id is distinct from v_actor then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if v_event.revision <> p_expected_revision then
    raise exception 'version_conflict' using errcode = 'PB409';
  end if;
  if v_event.deleted_at is not null then
    raise exception 'event_deleted' using errcode = 'PB422';
  end if;
  if p_status is null or p_status not in ('todo', 'doing', 'done') then
    raise exception 'status_basic_invalid' using errcode = 'PB422';
  end if;
  if v_event.status_basic = p_status then
    return private.event_json(v_event);
  end if;
  update public.events set status_basic = p_status, updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

-- ================= update_event：擁有者，或獲得全權交付的被指派人 =================

create or replace function public.update_event(
  p_event_id uuid,
  p_expected_revision integer,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[],
  p_due_date date,
  p_status_basic text,
  p_status_agile text,
  p_links jsonb,
  p_today date default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor   uuid := private.require_approved();
  v_event   public.events;
  v_custom  text := btrim(p_category_custom);
  v_problem text;
  v_tag_ids uuid[];
  v_current uuid[];
begin
  v_event := private.lock_readable_event(v_actor, p_event_id);
  if v_event.user_id <> v_actor
     and not (v_event.assignee_id is not distinct from v_actor and v_event.full_control) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if v_event.revision <> p_expected_revision then
    raise exception 'version_conflict' using errcode = 'PB409';
  end if;
  if v_event.deleted_at is not null then
    raise exception 'event_deleted' using errcode = 'PB422';
  end if;
  perform private.set_client_today(p_today);

  v_problem := private.validate_event_values(
    p_event_date, p_what, p_result, p_motivation, p_category_id, v_custom,
    v_event.category_id, v_event.event_date, p_due_date, p_status_basic, p_status_agile, p_links
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'PB422';
  end if;

  select coalesce(array_agg(x order by x), '{}') into v_tag_ids
  from unnest(private.resolve_tag_ids(v_event.project_id, p_tag_names)) as x;
  select coalesce(array_agg(et.tag_id order by et.tag_id), '{}') into v_current
  from public.event_tags et where et.event_id = p_event_id;

  if v_event.event_date = p_event_date
     and v_event.what = p_what
     and v_event.result = coalesce(p_result, '')
     and v_event.motivation = coalesce(p_motivation, '')
     and v_event.category_id is not distinct from p_category_id
     and v_event.category_custom is not distinct from v_custom
     and v_event.due_date is not distinct from p_due_date
     and v_event.status_basic = p_status_basic
     and v_event.status_agile = p_status_agile
     and v_event.links = p_links
     and v_current = v_tag_ids then
    return private.event_json(v_event);
  end if;

  delete from public.event_tags where event_id = p_event_id and tag_id <> all (v_tag_ids);
  insert into public.event_tags (event_id, tag_id, project_id)
  select p_event_id, t, v_event.project_id from unnest(v_tag_ids) as t
  on conflict do nothing;

  update public.events
  set event_date = p_event_date,
      what = p_what,
      result = coalesce(p_result, ''),
      motivation = coalesce(p_motivation, ''),
      category_id = p_category_id,
      category_custom = v_custom,
      due_date = p_due_date,
      status_basic = p_status_basic,
      status_agile = p_status_agile,
      links = p_links,
      updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

-- ================= 權限 =================
grant execute on function public.admin_set_project_lead(uuid, uuid, boolean) to authenticated;
grant execute on function public.list_project_members(uuid) to authenticated;
grant execute on function public.assign_event(uuid, uuid, date, text, text, text, uuid, text, text[], date, text, text, jsonb, date) to authenticated;
grant execute on function public.reassign_event(uuid, integer, uuid, date) to authenticated;
grant execute on function public.set_event_full_control(uuid, integer, boolean) to authenticated;
grant execute on function public.set_basic_status(uuid, integer, text) to authenticated;
