// 前端唯一的資料存取入口。元件只呼叫這裡的 api，不碰任何實作。
// 實作是 ./supabase.ts（階段 2 起）；啟動時由 main.tsx 呼叫 setApi 注入。

import type {
  AccountStatus,
  BasicStatus,
  AdminAccount,
  AuditEntry,
  CategoryInput,
  CreatedAccount,
  PasswordReset,
  Role,
  AdminProject,
  Category,
  EventInput,
  EventQuery,
  EventRecord,
  EventRevision,
  ImportResult,
  ImportRow,
  Member,
  Profile,
  Project,
  Tag,
} from '../types';

export interface Api {
  /**
   * 目前登入者的帳號狀態，用來決定顯示主畫面還是「待核准」「已停用」提示頁。
   * 已停用的人讀不到自己的 profile（資料庫回空），一律當作 disabled。
   */
  getAccountStatus(): Promise<AccountStatus>;
  /** 目前登入者。未核准或已停用時丟出 forbidden。 */
  getCurrentUser(): Promise<Profile>;
  /** 修改自己的顯示名稱（資料庫只開放本人改這個欄位）。 */
  updateDisplayName(name: string): Promise<void>;
  /** 目前登入者所屬的 project（只有成員看得到）。 */
  listMyProjects(): Promise<Project[]>;
  /** 指定 project 已核准的成員（可顯示在時間軸上），只有 id 與 display_name。不是成員時丟出 forbidden。 */
  listUsers(projectId: string): Promise<Member[]>;
  /** 指定 project 的固定類別（每個 project 各有一份）。不是成員時看不到任何類別。 */
  listCategories(projectId: string): Promise<Category[]>;
  /** 新增這個 project 的固定類別；任何 project 成員都可以，名稱在 project 內不分大小寫不可重複。 */
  createCategory(projectId: string, input: CategoryInput): Promise<void>;
  /** 改名、換色、調順序、停用或啟用；沒有刪除（已被事件使用的類別不能消失）。 */
  updateCategory(id: string, input: Partial<CategoryInput>): Promise<void>;
  /** 指定 project 的共用 tag。不是成員時看不到任何 tag。 */
  listTags(projectId: string): Promise<Tag[]>;
  /** 新增 tag；同名（不分大小寫）已存在時回傳既有的。任何 project 成員都可以。 */
  createTag(projectId: string, name: string): Promise<Tag>;
  /** 改名。名稱與別的 tag 重複時丟出 validation。事件不產生新版本。 */
  renameTag(id: string, name: string): Promise<Tag>;
  /** 刪除並從 project 內所有事件移除；不算事件的修改紀錄。 */
  deleteTag(id: string): Promise<{ removed_from_events: number }>;
  listEvents(query: EventQuery): Promise<EventRecord[]>;
  /** 在指定 project 新增事件；不是該 project 成員時丟出 forbidden。 */
  createEvent(projectId: string, input: EventInput): Promise<EventRecord>;
  /** expectedRevision 與目前版本不同時丟出 version_conflict，不寫入。 */
  updateEvent(id: string, expectedRevision: number, input: EventInput): Promise<EventRecord>;
  deleteEvent(id: string, expectedRevision: number): Promise<EventRecord>;
  /** lead 新增並指派給 project 成員；不是 lead 時丟出 forbidden，被指派人不合格丟出 validation。 */
  assignEvent(projectId: string, assigneeId: string, input: EventInput): Promise<EventRecord>;
  /** 改派：重新記錄指派日、收回全權交付。只有擁有者（lead）。 */
  reassignEvent(id: string, expectedRevision: number, assigneeId: string): Promise<EventRecord>;
  /** 全權交付或收回。只有擁有者（lead）。 */
  setEventFullControl(id: string, expectedRevision: number, on: boolean): Promise<EventRecord>;
  /** 只改 Basic 狀態：擁有者或被指派人。 */
  setBasicStatus(id: string, expectedRevision: number, status: BasicStatus): Promise<EventRecord>;
  restoreEvent(id: string, expectedRevision: number): Promise<EventRecord>;
  listRevisions(eventId: string): Promise<EventRevision[]>;
  /** 全部成功或全部不變（資料庫函式在單一交易內完成）。只建立匯入者本人的事件。 */
  importEvents(projectId: string, rows: readonly ImportRow[]): Promise<ImportResult>;

  // ---- 管理者專用：只管帳號、project、類別。沒有任何修改別人事件的方法。權限由資料庫強制。 ----
  /** 全部帳號（含 email）。 */
  adminListAccounts(): Promise<AdminAccount[]>;
  /** 核准、啟用（approved）或停用（disabled）。對自己、或停用最後一位管理者時資料庫會拒絕。 */
  adminSetAccountStatus(userId: string, status: 'approved' | 'disabled'): Promise<void>;
  adminSetRole(userId: string, role: Role): Promise<void>;
  /**
   * 建立登入帳號（由伺服器端函式代為執行，前端沒有高權限金鑰）。
   * password 為 null 時由伺服器隨機產生並只回傳這一次；自己指定時不會回傳。密碼規則由 Supabase Auth 強制。
   */
  adminCreateAccount(email: string, displayName: string, password: string | null): Promise<CreatedAccount>;
  adminResetPassword(userId: string, password: string | null): Promise<PasswordReset>;
  /** 匿名化移除：刪除登入身分，名字與事件保留。只有已停用的帳號能移除。 */
  adminRemoveAccount(userId: string): Promise<void>;
  /** 全部 project（不只自己所屬的）。 */
  adminListProjects(): Promise<AdminProject[]>;
  adminCreateProject(name: string): Promise<string>;
  /** 封存或還原：封存後成員讀不到也寫不進，資料保留。 */
  adminSetProjectArchived(projectId: string, archived: boolean): Promise<void>;
  /** 刪除沒有任何事件的 project（連同成員關係、類別、tag）；有事件時丟出 validation（project_not_empty）。 */
  adminDeleteProject(projectId: string): Promise<void>;
  adminListProjectMembers(projectId: string): Promise<string[]>;
  adminAddProjectMember(projectId: string, userId: string): Promise<void>;
  adminRemoveProjectMember(projectId: string, userId: string): Promise<void>;
  /** 該 project 的 lead（user id）。 */
  adminListProjectLeads(projectId: string): Promise<string[]>;
  /** 設定或取消 lead；對象必須是該 project 已核准的成員。 */
  adminSetProjectLead(projectId: string, userId: string, isLead: boolean): Promise<void>;
  /** 最近的稽核紀錄，新的在前。 */
  adminListAudit(limit: number): Promise<AuditEntry[]>;
}

let current: Api | null = null;

export function setApi(impl: Api): void {
  current = impl;
}

function impl(): Api {
  if (current === null) throw new Error('API 尚未初始化');
  return current;
}

export const api: Api = {
  getAccountStatus: () => impl().getAccountStatus(),
  updateDisplayName: (name) => impl().updateDisplayName(name),
  getCurrentUser: () => impl().getCurrentUser(),
  listMyProjects: () => impl().listMyProjects(),
  listUsers: (projectId) => impl().listUsers(projectId),
  listCategories: (projectId) => impl().listCategories(projectId),
  listTags: (projectId) => impl().listTags(projectId),
  createTag: (projectId, name) => impl().createTag(projectId, name),
  renameTag: (id, name) => impl().renameTag(id, name),
  deleteTag: (id) => impl().deleteTag(id),
  listEvents: (query) => impl().listEvents(query),
  createEvent: (projectId, input) => impl().createEvent(projectId, input),
  updateEvent: (id, expectedRevision, input) => impl().updateEvent(id, expectedRevision, input),
  assignEvent: (projectId, assigneeId, input) => impl().assignEvent(projectId, assigneeId, input),
  reassignEvent: (id, rev, assigneeId) => impl().reassignEvent(id, rev, assigneeId),
  setEventFullControl: (id, rev, on) => impl().setEventFullControl(id, rev, on),
  setBasicStatus: (id, rev, status) => impl().setBasicStatus(id, rev, status),
  adminListProjectLeads: (projectId) => impl().adminListProjectLeads(projectId),
  adminSetProjectLead: (projectId, userId, isLead) => impl().adminSetProjectLead(projectId, userId, isLead),
  deleteEvent: (id, expectedRevision) => impl().deleteEvent(id, expectedRevision),
  restoreEvent: (id, expectedRevision) => impl().restoreEvent(id, expectedRevision),
  listRevisions: (eventId) => impl().listRevisions(eventId),
  importEvents: (projectId, rows) => impl().importEvents(projectId, rows),
  adminListAccounts: () => impl().adminListAccounts(),
  adminSetAccountStatus: (userId, status) => impl().adminSetAccountStatus(userId, status),
  adminSetRole: (userId, role) => impl().adminSetRole(userId, role),
  adminCreateAccount: (email, displayName, password) => impl().adminCreateAccount(email, displayName, password),
  adminResetPassword: (userId, password) => impl().adminResetPassword(userId, password),
  adminRemoveAccount: (userId) => impl().adminRemoveAccount(userId),
  adminListProjects: () => impl().adminListProjects(),
  adminCreateProject: (name) => impl().adminCreateProject(name),
  adminSetProjectArchived: (projectId, archived) => impl().adminSetProjectArchived(projectId, archived),
  adminDeleteProject: (projectId) => impl().adminDeleteProject(projectId),
  adminListProjectMembers: (projectId) => impl().adminListProjectMembers(projectId),
  adminAddProjectMember: (projectId, userId) => impl().adminAddProjectMember(projectId, userId),
  adminRemoveProjectMember: (projectId, userId) => impl().adminRemoveProjectMember(projectId, userId),
  createCategory: (projectId, input) => impl().createCategory(projectId, input),
  updateCategory: (id, input) => impl().updateCategory(id, input),
  adminListAudit: (limit) => impl().adminListAudit(limit),
};
