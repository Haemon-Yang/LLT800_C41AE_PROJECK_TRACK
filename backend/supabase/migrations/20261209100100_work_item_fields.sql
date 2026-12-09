-- 階段 A（指派與工作項目）：事件加上期限、兩種狀態、連結。
-- 規格見 docs/requirements.md「指派與工作項目」。遷移檔只增不改，所以以新檔改結構、取代函式。
--
-- 沿用既有欄位 event_date 當作「開始日」（時間軸橫軸、不可晚於今天的規則都已經套在它上面），
-- 只新增 due_date，不另開 start_date，避免兩個日期欄位表達同一件事。
--
--   due_date      可為空（沒有期限）；有值時不可早於 event_date；可為未來。
--   status_basic  todo / doing / done（執行者自己的進度）
--   status_agile  new / active / resolved / closed（需求面的正式狀態）
--   links         最多 10 個，每個是 {url, title}，url 只接受 http(s)
--
-- 既有事件：狀態補為最終狀態（done / closed），沒有期限、沒有連結。
-- 這個階段還沒有指派，所以事件擁有者可以改自己的兩種狀態；誰能改哪種狀態的細則在階段 B。

-- ================= 結構 =================

-- 連結的格式檢查。放函式裡，欄位約束與函式驗證共用同一份規則。
create function private.valid_links(p_links jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when p_links is null or jsonb_typeof(p_links) <> 'array' then false
    when jsonb_array_length(p_links) > 10 then false
    else not exists (
      select 1 from jsonb_array_elements(p_links) l
      where case
        -- SQL 不保證 OR 的求值順序，所以用 CASE 依序檢查，避免對非物件呼叫 jsonb_object_keys。
        when jsonb_typeof(l) <> 'object' then true
        when exists (select 1 from jsonb_object_keys(l) k where k not in ('url', 'title')) then true
        when jsonb_typeof(l -> 'url') is distinct from 'string' then true
        when (l ->> 'url') !~ '^https?://[^[:space:]]+$' then true
        when char_length(l ->> 'url') > 2000 then true
        when l ? 'title' and jsonb_typeof(l -> 'title') <> 'string' then true
        when l ? 'title' and char_length(l ->> 'title') > 100 then true
        else false
      end
    )
  end
$$;

alter table public.events
  add column due_date     date,
  add column status_basic text  not null default 'done',
  add column status_agile text  not null default 'closed',
  add column links        jsonb not null default '[]'::jsonb;

alter table public.events
  add constraint events_due_after_start check (due_date is null or due_date >= event_date),
  add constraint events_status_basic_valid check (status_basic in ('todo', 'doing', 'done')),
  add constraint events_status_agile_valid check (status_agile in ('new', 'active', 'resolved', 'closed')),
  add constraint events_links_valid check (private.valid_links(links));

-- ================= 驗證 =================

drop function private.validate_event_values(date, text, text, text, uuid, text, uuid, date);
create function private.validate_event_values(
  p_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_custom text,
  p_keep_category_id uuid default null,
  p_keep_date date default null,
  p_due date default null,
  p_basic text default 'done',
  p_agile text default 'closed',
  p_links jsonb default '[]'::jsonb
) returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_date is null then
    return 'invalid_date';
  end if;
  if p_date is distinct from p_keep_date
     and p_date > private.today() + private.setting('future_days_allowed')::int then
    return 'future_date';
  end if;
  if p_due is not null and p_due < p_date then
    return 'due_before_start';
  end if;
  if p_what is null or p_what !~ '\S' then
    return 'what_required';
  end if;
  if char_length(p_what) > 2000 then
    return 'what_too_long';
  end if;
  if char_length(coalesce(p_result, '')) > 2000 then
    return 'result_too_long';
  end if;
  if char_length(coalesce(p_motivation, '')) > 2000 then
    return 'motivation_too_long';
  end if;
  if p_category_id is not null and p_custom is not null then
    return 'category_conflict';
  end if;
  if p_category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = p_category_id and (c.is_active or c.id = p_keep_category_id)
  ) then
    return 'category_inactive';
  end if;
  if p_custom is not null then
    if p_custom !~ '\S' then
      return 'category_blank';
    end if;
    if char_length(btrim(p_custom)) > 50 then
      return 'category_too_long';
    end if;
  end if;
  if p_basic is null or p_basic not in ('todo', 'doing', 'done') then
    return 'status_basic_invalid';
  end if;
  if p_agile is null or p_agile not in ('new', 'active', 'resolved', 'closed') then
    return 'status_agile_invalid';
  end if;
  if not private.valid_links(p_links) then
    return 'links_invalid';
  end if;
  return null;
end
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
    'tags', coalesce(
      (select jsonb_agg(t.name order by lower(t.name), t.name)
       from public.event_tags et join public.tags t on t.id = et.tag_id
       where et.event_id = e.id),
      '[]'::jsonb
    )
  )
$$;

-- ================= 觸發器 =================

create or replace function private.events_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_problem text;
begin
  new.revision := 1;
  new.created_at := clock_timestamp();
  new.updated_at := new.created_at;
  new.deleted_at := null;
  if new.category_custom is not null then
    new.category_custom := btrim(new.category_custom);
  end if;
  if not private.user_is_member(new.user_id, new.project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  v_problem := private.validate_event_values(
    new.event_date, new.what, new.result, new.motivation, new.category_id, new.category_custom,
    null, null, new.due_date, new.status_basic, new.status_agile, new.links
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'PB422';
  end if;
  return new;
end
$$;

create or replace function private.events_before_update() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_problem text;
begin
  if new.id <> old.id or new.project_id <> old.project_id
     or new.user_id <> old.user_id or new.created_at <> old.created_at then
    raise exception 'immutable_column' using errcode = 'PB403';
  end if;
  if new.category_custom is not null then
    new.category_custom := btrim(new.category_custom);
  end if;
  -- 什麼都沒變的修改不產生新版本。
  if new is not distinct from old then
    return null;
  end if;
  -- 已刪除的事件要先還原才能改。
  if old.deleted_at is not null and new.deleted_at is not null then
    raise exception 'event_deleted' using errcode = 'PB422';
  end if;
  v_problem := private.validate_event_values(
    new.event_date, new.what, new.result, new.motivation, new.category_id, new.category_custom,
    old.category_id, old.event_date, new.due_date, new.status_basic, new.status_agile, new.links
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'PB422';
  end if;
  -- 版本號由資料庫決定，使用者不能指定。
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end
$$;

-- ================= 函式 =================

drop function private.create_event_core(uuid, uuid, date, text, text, text, uuid, text, text[]);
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
  p_links jsonb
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
    due_date, status_basic, status_agile, links
  )
  values (
    v_id, p_project, p_actor, p_date, p_what, coalesce(p_result, ''), coalesce(p_motivation, ''), p_category_id, p_custom,
    p_due, coalesce(p_basic, 'done'), coalesce(p_agile, 'closed'), coalesce(p_links, '[]'::jsonb)
  )
  returning * into v_event;
  return v_event;
end
$$;

drop function public.create_event(uuid, date, text, text, text, uuid, text, text[], date);
create function public.create_event(
  p_project_id uuid,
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
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  perform private.set_client_today(p_today);
  v_event := private.create_event_core(
    v_actor, p_project_id, p_event_date, p_what, p_result, p_motivation,
    p_category_id, p_category_custom, p_tag_names,
    p_due_date, p_status_basic, p_status_agile, p_links
  );
  return private.event_json(v_event);
end
$$;

drop function public.update_event(uuid, integer, date, text, text, text, uuid, text, text[], date);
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

-- 匯入（schema_version 2）：每列另可帶 due_date、status_basic、status_agile、links；
-- 沒帶的欄位用預設（無期限、done、closed、無連結），所以版本 1 的檔案照舊可匯入。
-- 重複判斷仍是原本的四個欄位，不含新欄位。
drop function public.import_events(uuid, jsonb, date);
create function public.import_events(p_project_id uuid, p_rows jsonb, p_today date default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor     uuid := private.require_approved();
  v_max       int := private.setting('import_max_rows')::int;
  v_allowed   text[] := array['event_date', 'what', 'result', 'motivation', 'category', 'tags',
                              'due_date', 'status_basic', 'status_agile', 'links'];
  v_row       jsonb;
  v_n         int;
  v_i         int;
  v_errors    jsonb := '[]'::jsonb;
  v_items     jsonb := '[]'::jsonb;
  v_item      jsonb;
  v_date      date;
  v_due       date;
  v_what      text;
  v_result    text;
  v_motiv     text;
  v_category  text;
  v_cat_id    uuid;
  v_custom    text;
  v_basic     text;
  v_agile     text;
  v_links     jsonb;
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
    -- 欄位型別：缺少或 null 視為空，其他型別視為錯誤。
    if exists (
      select 1 from unnest(array['event_date', 'what', 'result', 'motivation', 'category', 'due_date', 'status_basic', 'status_agile']) f
      where v_row -> f is not null and jsonb_typeof(v_row -> f) not in ('string', 'null')
    ) or (v_row ? 'tags' and jsonb_typeof(v_row -> 'tags') not in ('array', 'null'))
      or (v_row ? 'links' and jsonb_typeof(v_row -> 'links') not in ('array', 'null')) then
      v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'wrong_type');
      continue;
    end if;

    v_what := coalesce(v_row ->> 'what', '');
    v_result := coalesce(v_row ->> 'result', '');
    v_motiv := coalesce(v_row ->> 'motivation', '');
    v_category := btrim(coalesce(v_row ->> 'category', ''));
    v_basic := coalesce(nullif(v_row ->> 'status_basic', ''), 'done');
    v_agile := coalesce(nullif(v_row ->> 'status_agile', ''), 'closed');
    v_links := coalesce(v_row -> 'links', '[]'::jsonb);
    if jsonb_typeof(v_links) = 'null' then
      v_links := '[]'::jsonb;
    end if;

    v_date := null;
    if coalesce(v_row ->> 'event_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then
      begin
        v_date := (v_row ->> 'event_date')::date;
      exception when others then
        v_date := null;
      end;
    end if;

    v_due := null;
    if coalesce(v_row ->> 'due_date', '') <> '' then
      if (v_row ->> 'due_date') ~ '^\d{4}-\d{2}-\d{2}$' then
        begin
          v_due := (v_row ->> 'due_date')::date;
        exception when others then
          v_due := null;
        end;
      end if;
      if v_due is null then
        v_errors := v_errors || jsonb_build_object('row', v_i + 1, 'message', 'invalid_due_date');
        continue;
      end if;
    end if;

    -- 名稱符合啟用中的固定類別就對應過去，否則當作自行輸入。
    v_cat_id := null;
    if v_category <> '' then
      select c.id into v_cat_id from public.categories c
      where c.is_active and lower(c.name) = lower(v_category);
    end if;
    v_custom := case when v_cat_id is null and v_category <> '' then v_category else null end;

    v_problem := private.validate_event_values(
      v_date, v_what, v_result, v_motiv, v_cat_id, v_custom,
      null, null, v_due, v_basic, v_agile, v_links
    );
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
      'due_date', v_due, 'status_basic', v_basic, 'status_agile', v_agile, 'links', v_links,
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
      array(select jsonb_array_elements_text(v_item -> 'tags')),
      (v_item ->> 'due_date')::date, v_item ->> 'status_basic', v_item ->> 'status_agile', v_item -> 'links'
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
grant execute on function public.create_event(uuid, date, text, text, text, uuid, text, text[], date, text, text, jsonb, date) to authenticated;
grant execute on function public.update_event(uuid, integer, date, text, text, text, uuid, text, text[], date, text, text, jsonb, date) to authenticated;
grant execute on function public.import_events(uuid, jsonb, date) to authenticated;
