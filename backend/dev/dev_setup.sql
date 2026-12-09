-- 僅開發用（測試用的 Supabase 專案）。不是遷移檔，不會被 db push 套用。
-- 使用方式：
--   1. Supabase 後台 → Authentication → Users → Add user → Create new user，
--      建立三個帳號（勾選 Auto Confirm User），密碼自己設，不要告訴別人或貼進任何檔案。
--   2. 把下面三個 email 改成你建立的帳號，在 SQL Editor 或 DBeaver 整段執行。
--   3. 前端（npm run dev）用這三個帳號登入，驗證管理者、成員、另一位成員。
-- 可重複執行。

-- 核准帳號並設定角色與顯示名稱
with who (email, role_name, display) as (
  values
    ('haemon_yang@wiwynn.com', 'admin',  'Haemon（admin）'),
    ('test_user1@example.test', 'member', 'bot1'),
    ('test2_user@example.test',   'member', 'bot2')
)
update public.profiles p
set status = 'approved', role = w.role_name, display_name = w.display, approved_at = coalesce(p.approved_at, now())
from who w
where p.email = lower(w.email);

-- project 與成員（三人都加入，管理者也要是成員才看得到事件）
insert into public.projects (name) values ('Project Board')
on conflict ((lower(name))) do nothing;

insert into public.project_members (project_id, user_id)
select pr.id, p.id
from public.projects pr, public.profiles p
where lower(pr.name) = 'project board' and p.status = 'approved'
on conflict do nothing;

-- 固定類別（每個 project 各一份；這裡只給開發用的 Project Board 一組預設）
insert into public.categories (project_id, name, color, sort_order)
select pr.id, c.name, c.color, c.sort_order
from public.projects pr,
  (values ('開發', '#0e7c86', 1), ('會議', '#3b6fd4', 2), ('研究', '#8a5cc2', 3), ('文件', '#d98a1f', 4), ('除錯', '#c4493f', 5)) as c(name, color, sort_order)
where lower(pr.name) = 'project board'
on conflict (project_id, (lower(name))) do nothing;

-- 檢查：應該看到三個已核准的帳號
select email, role, status from public.profiles order by email;
