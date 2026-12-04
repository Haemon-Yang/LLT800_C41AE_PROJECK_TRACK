-- 階段 2：資料表與約束。
-- 規格見 docs/data_model.md、docs/permissions_and_audit.md。遷移檔只增不改：要改請新增一個檔。
-- 這個檔只建結構。觸發器、函式、RLS 在後面三個檔。

-- 預設不把新物件的權限給 anon / authenticated，一律在 04 明確開放。
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- private：不經 API 暴露的輔助物件（設定、RLS 用的判斷函式、內部函式）。
create schema if not exists private;
revoke all on schema private from public, anon;

-- ---- 設定 ----
-- 會變的數值放這裡，不寫死在函式裡。只有維運者（SQL）能改。
create table private.app_settings (
  key   text primary key,
  value text not null
);
alter table private.app_settings enable row level security;
revoke all on private.app_settings from public, anon, authenticated;

insert into private.app_settings (key, value) values
  -- 「今天」以哪個時區計算。事件日期是純日期，判斷「不可晚於今天」要有一個基準。
  ('timezone', 'Asia/Taipei'),
  -- 事件日期可晚於今天幾天（data_model.md 預設 0）。
  ('future_days_allowed', '0'),
  -- 單次匯入筆數上限（security.md：單次匯入設筆數上限）。
  ('import_max_rows', '1000');

-- ---- profiles ----
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null unique,
  display_name text not null,
  role         text not null default 'member',
  status       text not null default 'pending',
  created_at   timestamptz not null default now(),
  approved_at  timestamptz,
  approved_by  uuid references public.profiles (id),
  constraint profiles_email_lowercase check (email = lower(email)),
  constraint profiles_display_name_valid check (display_name ~ '\S' and char_length(display_name) <= 50),
  constraint profiles_role_valid check (role in ('member', 'admin')),
  constraint profiles_status_valid check (status in ('pending', 'approved', 'disabled'))
);

-- ---- projects 與 project_members ----
create table public.projects (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now(),
  constraint projects_name_valid check (name ~ '\S' and char_length(name) <= 100)
);
create unique index projects_name_key on public.projects (lower(name));

create table public.project_members (
  project_id uuid not null references public.projects (id),
  user_id    uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);

-- ---- categories ----
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  color      text not null,
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  constraint categories_name_valid check (name ~ '\S' and char_length(name) <= 50),
  constraint categories_color_valid check (color ~ '^#[0-9a-fA-F]{6}$')
);
create unique index categories_name_key on public.categories (lower(name));

-- ---- tags ----
create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles (id),
  name       text not null,
  created_at timestamptz not null default now(),
  constraint tags_name_valid check (name ~ '\S' and char_length(name) <= 30),
  -- event_tags 的複合外鍵需要
  constraint tags_id_user_key unique (id, user_id)
);
create unique index tags_user_name_key on public.tags (user_id, lower(name));

-- ---- events ----
create table public.events (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id),
  user_id         uuid not null references public.profiles (id),
  event_date      date not null,
  what            text not null,
  result          text not null default '',
  motivation      text not null default '',
  category_id     uuid references public.categories (id),
  category_custom text,
  revision        integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  constraint events_what_valid check (what ~ '\S' and char_length(what) <= 2000),
  constraint events_result_valid check (char_length(result) <= 2000),
  constraint events_motivation_valid check (char_length(motivation) <= 2000),
  constraint events_category_exclusive check (category_id is null or category_custom is null),
  constraint events_category_custom_valid check (
    category_custom is null or (category_custom ~ '\S' and char_length(category_custom) <= 50)
  ),
  constraint events_revision_valid check (revision >= 1),
  -- event_tags 的複合外鍵需要
  constraint events_id_user_key unique (id, user_id)
);
create index events_project_date_idx on public.events (project_id, event_date);
create index events_user_date_idx on public.events (user_id, event_date);

-- ---- event_tags ----
-- user_id 與事件擁有者、tag 擁有者用複合外鍵綁在一起：事件只能掛擁有者自己的 tag，
-- 由資料庫約束強制，不靠函式檢查。
-- 事件那一側的外鍵延後到交易結束才檢查：新增事件時先寫 event_tags 再寫 events，
-- 這樣 events 的觸發器產生修改紀錄時，快照就已經包含 tag。
create table public.event_tags (
  event_id uuid not null,
  tag_id   uuid not null,
  user_id  uuid not null,
  primary key (event_id, tag_id),
  constraint event_tags_event_fk foreign key (event_id, user_id)
    references public.events (id, user_id) deferrable initially deferred,
  constraint event_tags_tag_fk foreign key (tag_id, user_id)
    references public.tags (id, user_id) on delete restrict
);
create index event_tags_tag_idx on public.event_tags (tag_id);

-- ---- event_revisions（只增不改，觸發器寫入）----
create table public.event_revisions (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id),
  revision    integer not null,
  change_type text not null,
  changed_at  timestamptz not null default now(),
  -- 一般操作一定有值；只有維運者直接用 SQL 或還原備份時可能為空
  changed_by  uuid references public.profiles (id),
  snapshot    jsonb not null,
  constraint event_revisions_change_type_valid check (change_type in ('create', 'update', 'delete', 'restore')),
  constraint event_revisions_event_revision_key unique (event_id, revision)
);

-- ---- audit_log（只增不改，函式與觸發器寫入）----
-- actor_id 不設外鍵：稽核紀錄不應該因為帳號被處理而受影響。
create table public.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  action      text not null,
  target_type text not null,
  target_id   text,
  detail      jsonb not null default '{}'::jsonb
);
create index audit_log_occurred_idx on public.audit_log (occurred_at desc);

-- 每張表都啟用 RLS。政策在 04；沒有政策就是全部拒絕。
alter table public.profiles        enable row level security;
alter table public.projects        enable row level security;
alter table public.project_members enable row level security;
alter table public.categories      enable row level security;
alter table public.tags            enable row level security;
alter table public.events          enable row level security;
alter table public.event_tags      enable row level security;
alter table public.event_revisions enable row level security;
alter table public.audit_log       enable row level security;
