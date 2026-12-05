-- 階段 2 修訂：tag 改為 project 內共用；「今天」改由前端帶使用者本機日期。
--
-- 1. tag 原本是每個使用者各自的詞彙。需求改為：同一 project 的成員共用同一組 tag，
--    任何成員都可以新增、改名、刪除；刪除會從 project 內所有事件移除該 tag，不算事件的修改紀錄
--    （舊版本的快照保留當時的名稱）。每次新增、改名、刪除都寫一筆稽核紀錄（只記 tag 名稱，不含事件內容）。
-- 2. 「事件日期不可晚於今天」原本以固定時區計算。需求改為依使用者所在時區一致運作：
--    前端把使用者本機的今天一起傳給資料庫，資料庫只接受與 UTC 今天相差不超過 1 天的值（時區最大差約 ±14 小時）。
--    這是防呆，不是安全邊界。
-- 遷移檔只增不改，所以以新檔改結構、取代函式。

-- ================= 「今天」 =================

delete from private.app_settings where key = 'timezone';

-- 前端帶來的今天，限制在 UTC 今天的前後 1 天內；沒帶就用 UTC 今天。只在目前交易有效。
create function private.set_client_today(p_today date) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_today is not null and abs(p_today - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'invalid_today' using errcode = 'PB422';
  end if;
  perform set_config('app.client_today', coalesce(p_today::text, ''), true);
end
$$;

create or replace function private.today() returns date
language sql stable security definer set search_path = ''
as $$
  select coalesce(nullif(current_setting('app.client_today', true), '')::date, (now() at time zone 'UTC')::date)
$$;

-- ================= tag 改為 project 共用 =================

-- 既有資料：依「project + 名稱（不分大小寫）」合併成共用 tag，並把事件的 tag 對應過去。
-- 沒有被任何事件使用的舊 tag 不保留（測試專案階段的資料）。
create temp table _tag_usage as
select e.project_id, et.event_id, t.name, t.user_id
from public.event_tags et
join public.events e on e.id = et.event_id
join public.tags t on t.id = et.tag_id;

create temp table _new_tags as
select gen_random_uuid() as id, project_id, min(name) as name, (array_agg(user_id order by name))[1] as created_by
from _tag_usage
group by project_id, lower(name);

create temp table _tag_map as
select u.event_id, n.id as tag_id, u.project_id
from _tag_usage u
join _new_tags n on n.project_id = u.project_id and lower(n.name) = lower(u.name);

alter table public.event_tags drop constraint event_tags_event_fk;
alter table public.event_tags drop constraint event_tags_tag_fk;
delete from public.event_tags;
delete from public.tags;

drop index public.tags_user_name_key;
alter table public.tags drop constraint tags_id_user_key;
alter table public.tags rename column user_id to created_by;
alter table public.tags add column project_id uuid not null references public.projects (id);
alter table public.tags add constraint tags_id_project_key unique (id, project_id);
create unique index tags_project_name_key on public.tags (project_id, lower(name));

alter table public.events add constraint events_id_project_key unique (id, project_id);

-- event_tags 改用 project 綁定：事件與 tag 必須屬於同一個 project，由資料庫約束強制。
alter table public.event_tags drop column user_id;
alter table public.event_tags add column project_id uuid not null default '00000000-0000-0000-0000-000000000000';
alter table public.event_tags alter column project_id drop default;
alter table public.event_tags add constraint event_tags_event_fk foreign key (event_id, project_id)
  references public.events (id, project_id) deferrable initially deferred;
alter table public.event_tags add constraint event_tags_tag_fk foreign key (tag_id, project_id)
  references public.tags (id, project_id) on delete restrict;

create or replace function private.tags_normalize() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' and (new.project_id <> old.project_id or new.created_by <> old.created_by) then
    raise exception 'immutable_column' using errcode = 'PB403';
  end if;
  return new;
end
$$;

insert into public.tags (id, project_id, name, created_by)
select id, project_id, name, created_by from _new_tags;
insert into public.event_tags (event_id, tag_id, project_id)
select event_id, tag_id, project_id from _tag_map;


-- 使用者不再直接寫 tags，一律走函式。
drop policy tags_select on public.tags;
drop policy tags_insert_own on public.tags;
drop policy tags_update_own on public.tags;
drop policy tags_delete_own on public.tags;
revoke all on public.tags from authenticated;
revoke insert (created_by, name), update (name) on public.tags from authenticated;
grant select on public.tags to authenticated;
create policy tags_select on public.tags for select to authenticated
  using ((select private.is_project_member(project_id)));

-- 以名稱找 project 內的 tag（不分大小寫），沒有就建立。回傳去重後的 id。
drop function private.resolve_tag_ids(uuid, text[]);
create function private.resolve_tag_ids(p_project uuid, p_names text[]) returns uuid[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids  uuid[] := '{}';
  v_name text;
  v_id   uuid;
begin
  foreach v_name in array coalesce(p_names, '{}') loop
    v_name := btrim(v_name);
    if v_name = '' or char_length(v_name) > 30 then
      raise exception 'tag_invalid' using errcode = 'PB422';
    end if;
    select t.id into v_id from public.tags t where t.project_id = p_project and lower(t.name) = lower(v_name);
    if v_id is null then
      insert into public.tags (project_id, created_by, name) values (p_project, auth.uid(), v_name) returning id into v_id;
      perform private.write_audit('tag.create', 'tag', v_id::text, jsonb_build_object('project_id', p_project, 'name', v_name));
    end if;
    if not (v_id = any (v_ids)) then
      v_ids := v_ids || v_id;
    end if;
  end loop;
  return v_ids;
end
$$;

create or replace function private.create_event_core(
  p_actor uuid,
  p_project uuid,
  p_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_custom text,
  p_tags text[]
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
  insert into public.events (id, project_id, user_id, event_date, what, result, motivation, category_id, category_custom)
  values (v_id, p_project, p_actor, p_date, p_what, coalesce(p_result, ''), coalesce(p_motivation, ''), p_category_id, p_custom)
  returning * into v_event;
  return v_event;
end
$$;

-- ---- tag 管理（任何 project 成員）----

create function private.lock_member_tag(p_actor uuid, p_tag_id uuid) returns public.tags
language plpgsql security definer set search_path = ''
as $$
declare
  v_tag public.tags;
begin
  select * into v_tag from public.tags where id = p_tag_id for update;
  if not found or not private.user_is_member(p_actor, v_tag.project_id) then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  return v_tag;
end
$$;

create function public.create_tag(p_project_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_name  text := btrim(coalesce(p_name, ''));
  v_tag   public.tags;
begin
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if v_name = '' or char_length(v_name) > 30 then
    raise exception 'tag_invalid' using errcode = 'PB422';
  end if;
  -- 名稱已存在（不分大小寫）時回傳既有的那一個，不報錯。
  select * into v_tag from public.tags t where t.project_id = p_project_id and lower(t.name) = lower(v_name);
  if not found then
    insert into public.tags (project_id, created_by, name) values (p_project_id, v_actor, v_name) returning * into v_tag;
    perform private.write_audit('tag.create', 'tag', v_tag.id::text, jsonb_build_object('project_id', p_project_id, 'name', v_tag.name));
  end if;
  return to_jsonb(v_tag);
end
$$;

-- 改名只改 tags；事件不產生新版本，舊版本快照保留當時的名稱。
create function public.rename_tag(p_tag_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_name  text := btrim(coalesce(p_name, ''));
  v_old   public.tags;
  v_tag   public.tags;
begin
  v_old := private.lock_member_tag(v_actor, p_tag_id);
  if v_name = '' or char_length(v_name) > 30 then
    raise exception 'tag_invalid' using errcode = 'PB422';
  end if;
  if v_old.name = v_name then
    return to_jsonb(v_old);
  end if;
  -- 與別的 tag 同名（不分大小寫）會違反唯一索引，錯誤碼 23505。
  update public.tags set name = v_name where id = p_tag_id returning * into v_tag;
  perform private.write_audit('tag.rename', 'tag', p_tag_id::text,
    jsonb_build_object('project_id', v_tag.project_id, 'old_name', v_old.name, 'name', v_tag.name));
  return to_jsonb(v_tag);
end
$$;

-- 刪除並從 project 內所有事件移除。事件本身不改、不產生新版本。
create function public.delete_tag(p_tag_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_tag   public.tags;
  v_count int;
begin
  v_tag := private.lock_member_tag(v_actor, p_tag_id);
  delete from public.event_tags where tag_id = p_tag_id;
  get diagnostics v_count = row_count;
  delete from public.tags where id = p_tag_id;
  perform private.write_audit('tag.delete', 'tag', p_tag_id::text,
    jsonb_build_object('project_id', v_tag.project_id, 'name', v_tag.name, 'removed_from_events', v_count));
  return jsonb_build_object('id', p_tag_id, 'removed_from_events', v_count);
end
$$;

-- ================= 事件函式：加入 p_today =================

drop function public.create_event(uuid, date, text, text, text, uuid, text, text[]);
create function public.create_event(
  p_project_id uuid,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[],
  p_today date default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
  v_event public.events;
begin
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  perform private.set_client_today(p_today);
  v_event := private.create_event_core(
    v_actor, p_project_id, p_event_date, p_what, p_result, p_motivation,
    p_category_id, p_category_custom, p_tag_names
  );
  return private.event_json(v_event);
end
$$;

drop function public.update_event(uuid, integer, date, text, text, text, uuid, text, text[]);
create function public.update_event(
  p_event_id uuid,
  p_expected_revision integer,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[],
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
  if v_event.user_id <> v_actor then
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
    v_event.category_id, v_event.event_date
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
     and v_current = v_tag_ids then
    return private.event_json(v_event);
  end if;

  -- 先改 tag 再改事件，修改紀錄的快照才是新的 tag。只有 tag 變動時，
  -- 靠更新 updated_at 讓這次寫入算一個版本。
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
      updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

drop function public.import_events(uuid, jsonb);
create function public.import_events(p_project_id uuid, p_rows jsonb, p_today date default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor     uuid := private.require_approved();
  v_max       int := private.setting('import_max_rows')::int;
  v_allowed   text[] := array['event_date', 'what', 'result', 'motivation', 'category', 'tags'];
  v_row       jsonb;
  v_n         int;
  v_i         int;
  v_errors    jsonb := '[]'::jsonb;
  v_items     jsonb := '[]'::jsonb;
  v_item      jsonb;
  v_date      date;
  v_what      text;
  v_result    text;
  v_motiv     text;
  v_category  text;
  v_cat_id    uuid;
  v_custom    text;
  v_tags      text[];
  v_tag       jsonb;
  v_problem   text;
  v_row_ok    boolean;
  v_seen      text[] := '{}';
  v_key       text;
  v_created   int := 0;
  v_skipped   int := 0;
begin
  perform private.set_client_today(p_today);
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'import_invalid' using errcode = 'PB422',
      detail = '[{"row":0,"message":"rows_not_array"}]';
  end if;
  v_n := jsonb_array_length(p_rows);
  if v_n > v_max then
    raise exception 'import_invalid' using errcode = 'PB422',
      detail = '[{"row":0,"message":"too_many_rows"}]';
  end if;

  -- 第一階段：逐列驗證，收集所有錯誤。
  for v_i in 0 .. v_n - 1 loop
    v_row := p_rows -> v_i;
    v_row_ok := true;

    if jsonb_typeof(v_row) <> 'object' then
      v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'row_not_object');
      continue;
    end if;
    -- 檔案裡有別的欄位（例如使用者）就整批拒絕，不採用。
    if exists (select 1 from jsonb_object_keys(v_row) k where k <> all (v_allowed)) then
      v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'unknown_field');
      continue;
    end if;
    -- 欄位型別：缺少或 null 視為空字串，其他型別視為錯誤。
    if exists (
      select 1 from unnest(array['event_date', 'what', 'result', 'motivation', 'category']) f
      where v_row -> f is not null and jsonb_typeof(v_row -> f) not in ('string', 'null')
    ) or (v_row ? 'tags' and jsonb_typeof(v_row -> 'tags') not in ('array', 'null')) then
      v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'wrong_type');
      continue;
    end if;

    v_what := coalesce(v_row ->> 'what', '');
    v_result := coalesce(v_row ->> 'result', '');
    v_motiv := coalesce(v_row ->> 'motivation', '');
    v_category := btrim(coalesce(v_row ->> 'category', ''));

    v_date := null;
    if coalesce(v_row ->> 'event_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then
      begin
        v_date := (v_row ->> 'event_date')::date;
      exception when others then
        v_date := null;
      end;
    end if;

    -- 名稱符合啟用中的固定類別就對應過去，否則當作自行輸入。
    v_cat_id := null;
    if v_category <> '' then
      select c.id into v_cat_id from public.categories c
      where c.is_active and lower(c.name) = lower(v_category);
    end if;
    v_custom := case when v_cat_id is null and v_category <> '' then v_category else null end;

    v_problem := private.validate_event_values(v_date, v_what, v_result, v_motiv, v_cat_id, v_custom);
    if v_problem is not null then
      v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', v_problem);
      continue;
    end if;

    v_tags := '{}';
    if jsonb_typeof(v_row -> 'tags') = 'array' then
      for v_tag in select * from jsonb_array_elements(v_row -> 'tags') loop
        if jsonb_typeof(v_tag) <> 'string'
           or btrim(v_tag #>> '{}') = ''
           or char_length(btrim(v_tag #>> '{}')) > 30 then
          v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'tag_invalid');
          v_row_ok := false;
          exit;
        end if;
        v_tags := v_tags || btrim(v_tag #>> '{}');
      end loop;
    end if;
    if not v_row_ok then
      continue;
    end if;

    v_items := v_items || jsonb_build_object(
      'event_date', v_date, 'what', v_what, 'result', v_result, 'motivation', v_motiv,
      'category_id', v_cat_id, 'category_custom', v_custom, 'tags', to_jsonb(v_tags),
      'category_label', coalesce(
        (select c.name from public.categories c where c.id = v_cat_id), v_custom, ''
      )
    );
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    raise exception 'import_invalid' using errcode = 'PB422', detail = v_errors::text;
  end if;

  -- 第二階段：先收集自己已有的事件當重複判斷基準，再逐筆建立。任何失敗整個交易回復。
  select coalesce(array_agg(
    concat_ws(chr(31), e.event_date::text, e.what, e.result, e.motivation,
      lower(btrim(coalesce((select c.name from public.categories c where c.id = e.category_id), e.category_custom, ''))))
  ), '{}') into v_seen
  from public.events e
  where e.user_id = v_actor and e.project_id = p_project_id and e.deleted_at is null;

  perform set_config('app.suppress_event_audit', 'on', true);
  for v_item in select * from jsonb_array_elements(v_items) loop
    v_key := concat_ws(chr(31), v_item ->> 'event_date', v_item ->> 'what', v_item ->> 'result',
      v_item ->> 'motivation', lower(v_item ->> 'category_label'));
    if v_key = any (v_seen) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_seen := v_seen || v_key;
    perform private.create_event_core(
      v_actor, p_project_id,
      (v_item ->> 'event_date')::date, v_item ->> 'what', v_item ->> 'result', v_item ->> 'motivation',
      (v_item ->> 'category_id')::uuid, v_item ->> 'category_custom',
      array(select jsonb_array_elements_text(v_item -> 'tags'))
    );
    v_created := v_created + 1;
  end loop;
  perform set_config('app.suppress_event_audit', 'off', true);

  perform private.write_audit(
    'event.import', 'project', p_project_id::text,
    jsonb_build_object('created', v_created, 'skipped_duplicates', v_skipped)
  );
  return jsonb_build_object('created', v_created, 'skipped_duplicates', v_skipped);
end
$$;


-- ================= 權限 =================
grant execute on function public.create_event(uuid, date, text, text, text, uuid, text, text[], date) to authenticated;
grant execute on function public.update_event(uuid, integer, date, text, text, text, uuid, text, text[], date) to authenticated;
grant execute on function public.import_events(uuid, jsonb, date) to authenticated;
grant execute on function public.create_tag(uuid, text) to authenticated;
grant execute on function public.rename_tag(uuid, text) to authenticated;
grant execute on function public.delete_tag(uuid) to authenticated;

drop table _tag_map;
drop table _new_tags;
drop table _tag_usage;
