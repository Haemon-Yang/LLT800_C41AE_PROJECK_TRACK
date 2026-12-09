-- 備份腳本（backend/scripts/backup.py）用高權限金鑰（service_role）讀資料。
-- 階段 2 的權限遷移把 service_role 的資料表讀取權限收掉了（只剩 REFERENCES、TRIGGER、TRUNCATE），
-- 所以備份讀取會得到 403 permission denied（2026-12-11 以真實金鑰實測發現）。
-- 這裡只補「讀取」：備份不需要寫入，也不應該有。service_role 本來就繞過 RLS，
-- 這把金鑰只放 private repo 的 Actions secrets 與維運者本機，不進前端。
-- 整檔在同一個交易內，可重複執行。

begin;

grant select on
  public.profiles,
  public.projects,
  public.project_members,
  public.categories,
  public.tags,
  public.events,
  public.event_tags,
  public.event_revisions,
  public.audit_log
to service_role;

commit;
