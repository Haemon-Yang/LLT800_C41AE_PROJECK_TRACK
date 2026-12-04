-- 修正：匯入的重複判斷鍵原本用 chr(0) 當分隔，Postgres 的 text 不允許 NUL 字元，實際執行時失敗。
-- 改用 chr(31)（單位分隔字元）。遷移檔只增不改，所以用新檔以 create or replace 取代函式。

create or replace function public.import_events(p_project_id uuid, p_rows jsonb) returns jsonb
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

