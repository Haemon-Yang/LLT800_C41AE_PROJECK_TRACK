// 前端唯一的資料存取入口。元件只呼叫這裡的 api，不碰任何實作。
// 實作是 ./supabase.ts（階段 2 起）；啟動時由 main.tsx 呼叫 setApi 注入。

import type {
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
  /** 目前登入者。未核准或已停用時丟出 forbidden。 */
  getCurrentUser(): Promise<Profile>;
  /** 目前登入者所屬的 project（只有成員看得到）。 */
  listMyProjects(): Promise<Project[]>;
  /** 指定 project 已核准的成員（可顯示在時間軸上），只有 id 與 display_name。不是成員時丟出 forbidden。 */
  listUsers(projectId: string): Promise<Member[]>;
  listCategories(): Promise<Category[]>;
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
  restoreEvent(id: string, expectedRevision: number): Promise<EventRecord>;
  listRevisions(eventId: string): Promise<EventRevision[]>;
  /** 全部成功或全部不變（資料庫函式在單一交易內完成）。只建立匯入者本人的事件。 */
  importEvents(projectId: string, rows: readonly ImportRow[]): Promise<ImportResult>;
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
  getCurrentUser: () => impl().getCurrentUser(),
  listMyProjects: () => impl().listMyProjects(),
  listUsers: (projectId) => impl().listUsers(projectId),
  listCategories: () => impl().listCategories(),
  listTags: (projectId) => impl().listTags(projectId),
  createTag: (projectId, name) => impl().createTag(projectId, name),
  renameTag: (id, name) => impl().renameTag(id, name),
  deleteTag: (id) => impl().deleteTag(id),
  listEvents: (query) => impl().listEvents(query),
  createEvent: (projectId, input) => impl().createEvent(projectId, input),
  updateEvent: (id, expectedRevision, input) => impl().updateEvent(id, expectedRevision, input),
  deleteEvent: (id, expectedRevision) => impl().deleteEvent(id, expectedRevision),
  restoreEvent: (id, expectedRevision) => impl().restoreEvent(id, expectedRevision),
  listRevisions: (eventId) => impl().listRevisions(eventId),
  importEvents: (projectId, rows) => impl().importEvents(projectId, rows),
};
