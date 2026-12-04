-- 階段 2：資料庫函式（前端透過 supabase.rpc 呼叫）。
--
-- 事件的新增、修改、刪除、還原、匯入只能走這些函式，使用者對 events、event_tags 沒有寫入權限。
-- 原因：tag 以名稱給、版本衝突要有明確結果、匯入要全成功或全不變，都需要在單一交易內完成。
-- 函式用 security definer，所以每個函式都自己檢查身分與擁有者，不依賴 RLS。
-- 回傳的事件是 jsonb：events 的欄位加上 tag_ids。

-- ---- 內部輔助 ----

create function private.event_json(e public.events) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(e) || jsonb_build_object(
    'tag_ids',
    coalesce(
      (select jsonb_agg(et.tag_id order by et.tag_id) from public.event_tags et where et.event_id = e.id),
      '[]'::jsonb
    )
  )
$$;

-- 以名稱找擁有者自己的 tag（不分大小寫），沒有就建立。回傳去重後的 id。
create function private.resolve_tag_ids(p_user uuid, p_names text[]) returns uuid[]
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
    v_id := null;
    select t.id into v_id from public.tags t where t.user_id = p_user and lower(t.name) = lower(v_name);
    if v_id is null then
      insert into public.tags (user_id, name) values (p_user, v_name) returning id into v_id;
    end if;
    if not (v_id = any (v_ids)) then
      v_ids := v_ids || v_id;
    end if;
  end loop;
  return v_ids;
end
$$;

-- 先寫 event_tags 再寫 events（event_tags 對 events 的外鍵延後檢查），
-- 讓 events 的觸發器產生修改紀錄時快照已經包含 tag。
create function private.create_event_core(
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
  v_tag_ids := private.resolve_tag_ids(p_actor, p_tags);
  insert into public.event_tags (event_id, tag_id, user_id)
  select v_id, t, p_actor from unnest(v_tag_ids) as t;
  insert into public.events (id, project_id, user_id, event_date, what, result, motivation, category_id, category_custom)
  values (v_id, p_project, p_actor, p_date, p_what, coalesce(p_result, ''), coalesce(p_motivation, ''), p_category_id, p_custom)
  returning * into v_event;
  return v_event;
end
$$;

-- 讀得到才算存在：不是成員、或別人已刪除的事件，對呼叫者等於不存在。順便鎖住該列。
create function private.lock_readable_event(p_actor uuid, p_event_id uuid) returns public.events
language plpgsql security definer set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found
     or not private.user_is_member(p_actor, v_event.project_id)
     or (v_event.deleted_at is not null and v_event.user_id <> p_actor) then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  return v_event;
end
$$;

create function private.set_event_deleted(p_event_id uuid, p_expected_revision integer, p_deleted boolean)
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
  if p_deleted = (v_event.deleted_at is not null) then
    raise exception 'invalid_state' using errcode = 'PB422';
  end if;
  update public.events
  set deleted_at = case when p_deleted then clock_timestamp() else null end,
      updated_at = clock_timestamp()
  where id = p_event_id
  returning * into v_event;
  return private.event_json(v_event);
end
$$;

-- ---- 事件 ----

create function public.create_event(
  p_project_id uuid,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[]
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
  v_event := private.create_event_core(
    v_actor, p_project_id, p_event_date, p_what, p_result, p_motivation,
    p_category_id, p_category_custom, p_tag_names
  );
  return private.event_json(v_event);
end
$$;

-- p_expected_revision 與目前版本不同就拒絕（version_conflict），不寫入。
-- 內容與 tag 都沒變時不寫入、不產生新版本，直接回傳目前的事件。
create function public.update_event(
  p_event_id uuid,
  p_expected_revision integer,
  p_event_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_category_custom text,
  p_tag_names text[]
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

  v_problem := private.validate_event_values(
    p_event_date, p_what, p_result, p_motivation, p_category_id, v_custom,
    v_event.category_id, v_event.event_date
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'PB422';
  end if;

  select coalesce(array_agg(x order by x), '{}') into v_tag_ids
  from unnest(private.resolve_tag_ids(v_actor, p_tag_names)) as x;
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
  insert into public.event_tags (event_id, tag_id, user_id)
  select p_event_id, t, v_actor from unnest(v_tag_ids) as t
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

create function public.delete_event(p_event_id uuid, p_expected_revision integer) returns jsonb
language sql security definer set search_path = ''
as $$ select private.set_event_deleted(p_event_id, p_expected_revision, true) $$;

create function public.restore_event(p_event_id uuid, p_expected_revision integer) returns jsonb
language sql security definer set search_path = ''
as $$ select private.set_event_deleted(p_event_id, p_expected_revision, false) $$;

-- ---- 匯入 ----
-- p_rows：[{event_date, what, result, motivation, category, tags}, ...]（見 data_model.md）。
-- 只建立呼叫者本人的新事件。整批驗證，任何一列不合格就整批不寫入，
-- 錯誤以 PB422 'import_invalid' 回傳，detail 是 [{row, message}] 的 JSON。
-- 重複列（同一使用者、同 project、同日期、三個文字欄位與類別完全相同，類別不分大小寫）跳過並計數。

create function public.import_events(p_project_id uuid, p_rows jsonb) returns jsonb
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
    concat_ws(chr(0), e.event_date::text, e.what, e.result, e.motivation,
      lower(btrim(coalesce((select c.name from public.categories c where c.id = e.category_id), e.category_custom, ''))))
  ), '{}') into v_seen
  from public.events e
  where e.user_id = v_actor and e.project_id = p_project_id and e.deleted_at is null;

  perform set_config('app.suppress_event_audit', 'on', true);
  for v_item in select * from jsonb_array_elements(v_items) loop
    v_key := concat_ws(chr(0), v_item ->> 'event_date', v_item ->> 'what', v_item ->> 'result',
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

-- ---- 成員名單 ----
-- 其他成員只看得到 display_name，不開放直接讀 profiles。只列已核准、同一個 project 的成員。

create function public.list_project_members(p_project_id uuid)
returns table (id uuid, display_name text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_approved();
begin
  if not private.user_is_member(v_actor, p_project_id) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return query
    select p.id, p.display_name
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    where m.project_id = p_project_id and p.status = 'approved'
    order by p.display_name, p.id;
end
$$;

-- ---- 管理者：帳號 ----
-- 管理者不能核准、停用、降級自己。最後一位管理者保護在 profiles 的觸發器。

create function public.admin_set_account_status(p_user_id uuid, p_status text) returns void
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

create function public.admin_set_role(p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_admin();
begin
  if p_role not in ('member', 'admin') then
    raise exception 'invalid_role' using errcode = 'PB422';
  end if;
  if p_user_id = v_actor then
    raise exception 'cannot_target_self' using errcode = 'PB403';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PB404';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
end
$$;

-- ---- 管理者：project 與成員 ----

create function public.admin_create_project(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin();
  insert into public.projects (name) values (btrim(p_name)) returning id into v_id;
  return v_id;
end
$$;

create function public.admin_add_project_member(p_project_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  insert into public.project_members (project_id, user_id) values (p_project_id, p_user_id)
  on conflict do nothing;
end
$$;

create function public.admin_remove_project_member(p_project_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.project_members where project_id = p_project_id and user_id = p_user_id;
end
$$;
