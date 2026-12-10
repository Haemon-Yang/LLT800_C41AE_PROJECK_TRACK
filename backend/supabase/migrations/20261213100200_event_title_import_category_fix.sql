-- 20261213100100_event_title.sql 以 20261209 版的 import_events 為底重建函式，
-- 因此退回「類別名稱不分 project」的舊查詢。這裡把 20261212100100 的修正再套一次：
-- 匯入時名稱只對應「這個 project」啟用中的類別。

do $$
declare
  v_src text;
  v_old constant text := E'      where c.is_active and lower(c.name) = lower(v_category);';
  v_new constant text := E'      where c.project_id = p_project_id and c.is_active and lower(c.name) = lower(v_category);';
begin
  select pg_get_functiondef('public.import_events(uuid, jsonb, date)'::regprocedure) into v_src;
  if position(v_old in v_src) = 0 then
    raise exception 'import_events: expected category lookup not found';
  end if;
  execute replace(v_src, v_old, v_new);
end $$;
