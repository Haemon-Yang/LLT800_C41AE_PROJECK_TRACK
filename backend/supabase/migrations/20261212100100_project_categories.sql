-- 固定類別改為每個 project 各一份，project 的成員都能新增、改名、換色、調順序、停用與啟用。
--
-- 舊行為：類別全站共用，只有管理者能維護。
-- 新行為：類別屬於一個 project（categories.project_id）；該 project 的成員可維護，其他 project 的人看不到也改不了。
--   * 事件的 category_id 必須屬於事件所在的 project（資料庫觸發器強制）。
--   * 新建的 project 沒有任何類別（成員自己新增，或直接輸入自己的類別）。
--   * 仍然沒有刪除：已被事件使用的類別只能停用。
--
-- 資料搬移：每個既有 project 各複製一份目前的全部類別（名稱、顏色、順序、啟用狀態不變），
-- 事件改指向自己 project 的那一份，最後刪掉舊的共用列。
-- 搬移事件的 category_id 是技術性的重新指向（類別名稱沒變），所以暫時停用 events 的使用者觸發器，
-- 不產生修改紀錄、不增加版本號、不寫稽核。整個檔案在一個交易內，失敗會整個回復。

begin;

alter table public.categories add column project_id uuid references public.projects (id);
-- 舊的「全站名稱唯一」要先拿掉，複製出來的同名類別才放得進去；之後換成「project 內名稱唯一」。
drop index public.categories_name_key;

-- 搬移期間不要為複製出來的列寫稽核（沒有登入者），事件也不要產生修改紀錄。
alter table public.categories disable trigger user;
alter table public.events disable trigger user;

insert into public.categories (project_id, name, color, sort_order, is_active)
select p.id, c.name, c.color, c.sort_order, c.is_active
from public.projects p
cross join public.categories c
where c.project_id is null;

update public.events e
set category_id = n.id
from public.categories o, public.categories n
where e.category_id = o.id
  and o.project_id is null
  and n.project_id = e.project_id
  and n.name = o.name;

-- 還有事件指向沒有被搬走的共用列就中止（整個交易回復），不留下指向已刪除類別的事件。
do $$
begin
  if exists (
    select 1 from public.events e
    join public.categories c on c.id = e.category_id
    where c.project_id is null
  ) then
    raise exception 'category migration incomplete';
  end if;
end $$;

delete from public.categories where project_id is null;

alter table public.events enable trigger user;
alter table public.categories enable trigger user;

alter table public.categories alter column project_id set not null;
create unique index categories_project_name_key on public.categories (project_id, lower(name));

-- ================= 事件的類別必須屬於同一個 project =================

create function private.events_check_category() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.project_id = new.project_id
  ) then
    raise exception 'category_inactive' using errcode = 'PB422';
  end if;
  return new;
end
$$;

create trigger events_check_category before insert or update of category_id, project_id on public.events
  for each row execute function private.events_check_category();

-- ================= 權限：project 成員可維護自己 project 的類別 =================

drop policy categories_select on public.categories;
drop policy categories_insert_admin on public.categories;
drop policy categories_update_admin on public.categories;

-- project_id 只能在新增時指定，不能事後改（更新的欄位授權不含 project_id）。
grant insert (project_id) on public.categories to authenticated;

create policy categories_select on public.categories for select to authenticated
  using ((select private.is_project_member(project_id)));
create policy categories_insert_member on public.categories for insert to authenticated
  with check ((select private.is_project_member(project_id)));
create policy categories_update_member on public.categories for update to authenticated
  using ((select private.is_project_member(project_id)))
  with check ((select private.is_project_member(project_id)));

-- ================= 稽核：記錄類別屬於哪個 project =================

create or replace function private.audit_catalog_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'categories' then
    perform private.write_audit(
      case tg_op when 'INSERT' then 'category.create' else 'category.update' end,
      'category', new.id::text,
      case tg_op
        when 'INSERT' then jsonb_build_object('project_id', new.project_id, 'is_active', new.is_active)
        else jsonb_build_object('project_id', new.project_id, 'is_active', new.is_active, 'was_active', old.is_active)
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

-- ================= 匯入：名稱只對應「這個 project」啟用中的類別 =================
-- 其餘內容與 20261209100100_work_item_fields.sql 的 import_events 相同，只改類別查詢那一行。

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

commit;
