-- 階段 2：輔助函式與觸發器（修改紀錄、稽核紀錄、版本號、最後一位管理者保護）。
--
-- 錯誤約定（前端依 SQLSTATE 判斷種類，message 是固定的鍵，不是給人看的句子）：
--   PB403 forbidden / PB404 not_found / PB409 version_conflict、last_admin / PB422 validation
-- PB422 的 message 是欄位問題的鍵（what_required 等），匯入時 detail 是逐列錯誤的 JSON。

-- ---- 設定與時間 ----

create function private.setting(p_key text) returns text
language sql stable security definer set search_path = ''
as $$ select value from private.app_settings where key = p_key $$;

-- 「今天」：以設定的時區計算，純日期不做其他轉換。
create function private.today() returns date
language sql stable security definer set search_path = ''
as $$ select (now() at time zone private.setting('timezone'))::date $$;

-- ---- 身分判斷（RLS 與函式共用）----
-- security definer：讀 profiles 時不受 RLS 影響，否則政策會遞迴。

create function private.is_approved() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'approved')
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'approved' and p.role = 'admin'
  )
$$;

create function private.user_is_member(p_user uuid, p_project uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    join public.profiles p on p.id = m.user_id
    where m.project_id = p_project and m.user_id = p_user and p.status = 'approved'
  )
$$;

create function private.is_project_member(p_project uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.user_is_member(auth.uid(), p_project) $$;

-- 函式入口用：不是已核准的人就拒絕，並回傳目前使用者 id。
create function private.require_approved() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not exists (select 1 from public.profiles p where p.id = v_uid and p.status = 'approved') then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return v_uid;
end
$$;

create function private.require_admin() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not exists (
       select 1 from public.profiles p
       where p.id = v_uid and p.status = 'approved' and p.role = 'admin'
     ) then
    raise exception 'forbidden' using errcode = 'PB403';
  end if;
  return v_uid;
end
$$;

-- ---- 稽核紀錄 ----
-- 不放事件內文與 email，只記誰在何時對什麼做了什麼。

create function private.write_audit(p_action text, p_target_type text, p_target_id text, p_detail jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, target_type, target_id, detail)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_detail, '{}'::jsonb))
$$;

-- ---- 只增不改：event_revisions、audit_log ----
-- 擋所有角色，包含資料表擁有者與高權限的服務角色。

create function private.forbid_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'PB403';
end
$$;

create trigger event_revisions_append_only before update or delete on public.event_revisions
  for each row execute function private.forbid_change();
create trigger event_revisions_no_truncate before truncate on public.event_revisions
  for each statement execute function private.forbid_change();
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function private.forbid_change();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.forbid_change();

-- ---- 登入帳號 → profiles ----

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 50);
begin
  if v_name = '' then
    v_name := left(btrim(split_part(coalesce(new.email, ''), '@', 1)), 50);
  end if;
  if v_name = '' then
    v_name := 'user';
  end if;
  insert into public.profiles (id, email, display_name)
  values (new.id, lower(new.email), v_name);
  return new;
end
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- 備份與修改紀錄都以 email 識別，登入服務改了 email 就要同步。
create function private.sync_profile_email() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end
$$;

create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.sync_profile_email();

-- ---- profiles：最後一位管理者保護與稽核 ----
-- 不論從哪條路徑（函式、SQL、高權限服務角色）修改都會經過。

create function private.protect_last_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'admin' and old.status = 'approved'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'approved') then
    -- 兩位管理者同時互相停用時，靠這把鎖排成先後，後到的會看到前一個的結果。
    perform pg_advisory_xact_lock(hashtext('project_board.last_admin'));
    if not exists (
      select 1 from public.profiles p
      where p.id <> old.id and p.role = 'admin' and p.status = 'approved'
    ) then
      raise exception 'last_admin' using errcode = 'PB409';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger profiles_protect_last_admin before update or delete on public.profiles
  for each row execute function private.protect_last_admin();

create function private.profiles_audit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status is distinct from new.status then
    perform private.write_audit(
      case
        when new.status = 'approved' and old.status = 'pending' then 'account.approve'
        when new.status = 'approved' then 'account.enable'
        when new.status = 'disabled' then 'account.disable'
        else 'account.status_change'
      end,
      'profile', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status)
    );
  end if;
  if old.role is distinct from new.role then
    perform private.write_audit(
      'account.role_change', 'profile', new.id::text,
      jsonb_build_object('from', old.role, 'to', new.role)
    );
  end if;
  return null;
end
$$;

create trigger profiles_audit_trigger after update on public.profiles
  for each row execute function private.profiles_audit();

-- ---- 固定類別、project、成員的稽核 ----

create function private.audit_catalog_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'categories' then
    perform private.write_audit(
      case tg_op when 'INSERT' then 'category.create' else 'category.update' end,
      'category', new.id::text,
      case tg_op
        when 'INSERT' then jsonb_build_object('is_active', new.is_active)
        else jsonb_build_object('is_active', new.is_active, 'was_active', old.is_active)
      end
    );
  elsif tg_table_name = 'projects' then
    perform private.write_audit('project.create', 'project', new.id::text, '{}'::jsonb);
  elsif tg_table_name = 'project_members' then
    if tg_op = 'INSERT' then
      perform private.write_audit(
        'project.member_add', 'project', new.project_id::text,
        jsonb_build_object('user_id', new.user_id)
      );
    else
      perform private.write_audit(
        'project.member_remove', 'project', old.project_id::text,
        jsonb_build_object('user_id', old.user_id)
      );
    end if;
  end if;
  return null;
end
$$;

create trigger categories_audit after insert or update on public.categories
  for each row execute function private.audit_catalog_change();
create trigger projects_audit after insert on public.projects
  for each row execute function private.audit_catalog_change();
create trigger project_members_audit after insert or delete on public.project_members
  for each row execute function private.audit_catalog_change();

-- ---- tags ----

create function private.tags_normalize() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'immutable_column' using errcode = 'PB403';
  end if;
  return new;
end
$$;

create trigger tags_normalize_trigger before insert or update on public.tags
  for each row execute function private.tags_normalize();

-- ---- events ----

-- 欄位內容驗證，回傳問題的鍵，沒問題回傳 null。觸發器與匯入共用，避免兩份規則。
-- p_keep_*：修改時允許保留原本的值（已停用的類別、已存在的日期）。
create function private.validate_event_values(
  p_date date,
  p_what text,
  p_result text,
  p_motivation text,
  p_category_id uuid,
  p_custom text,
  p_keep_category_id uuid default null,
  p_keep_date date default null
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
  return null;
end
$$;

-- 事件快照：修改紀錄的內容。tag 以名稱存。
create function private.event_snapshot(e public.events) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'event_date', e.event_date,
    'what', e.what,
    'result', e.result,
    'motivation', e.motivation,
    'category', coalesce((select c.name from public.categories c where c.id = e.category_id), e.category_custom),
    'tags', coalesce(
      (select jsonb_agg(t.name order by lower(t.name), t.name)
       from public.event_tags et join public.tags t on t.id = et.tag_id
       where et.event_id = e.id),
      '[]'::jsonb
    )
  )
$$;

create function private.events_before_insert() returns trigger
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
    new.event_date, new.what, new.result, new.motivation, new.category_id, new.category_custom
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'PB422';
  end if;
  return new;
end
$$;

create function private.events_before_update() returns trigger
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
    old.category_id, old.event_date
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

-- 每次新增、修改、標記刪除、還原都寫一列 event_revisions，並寫 audit_log。
-- 匯入時由函式設定 app.suppress_event_audit，改寫一筆 event.import（修改紀錄照常寫）。
create function private.events_after_write() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_type text;
begin
  if tg_op = 'INSERT' then
    v_type := 'create';
  elsif old.deleted_at is null and new.deleted_at is not null then
    v_type := 'delete';
  elsif old.deleted_at is not null and new.deleted_at is null then
    v_type := 'restore';
  else
    v_type := 'update';
  end if;

  insert into public.event_revisions (event_id, revision, change_type, changed_at, changed_by, snapshot)
  values (new.id, new.revision, v_type, new.updated_at, auth.uid(), private.event_snapshot(new));

  if coalesce(current_setting('app.suppress_event_audit', true), '') <> 'on' then
    perform private.write_audit(
      'event.' || v_type, 'event', new.id::text, jsonb_build_object('revision', new.revision)
    );
  end if;
  return null;
end
$$;

create trigger events_before_insert_trigger before insert on public.events
  for each row execute function private.events_before_insert();
create trigger events_before_update_trigger before update on public.events
  for each row execute function private.events_before_update();
create trigger events_after_write_trigger after insert or update on public.events
  for each row execute function private.events_after_write();

-- 沒有人能真正刪除事件資料列（包含維運者與高權限服務角色）。
create function private.forbid_event_delete() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'events cannot be deleted, mark deleted_at instead' using errcode = 'PB403';
end
$$;

create trigger events_no_delete before delete on public.events
  for each row execute function private.forbid_event_delete();
create trigger events_no_truncate before truncate on public.events
  for each statement execute function private.forbid_event_delete();
