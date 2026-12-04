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
  listTags(): Promise<Tag[]>;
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
  listTags: () => impl().listTags(),
  listEvents: (query) => impl().listEvents(query),
  createEvent: (projectId, input) => impl().createEvent(projectId, input),
  updateEvent: (id, expectedRevision, input) => impl().updateEvent(id, expectedRevision, input),
  deleteEvent: (id, expectedRevision) => impl().deleteEvent(id, expectedRevision),
  restoreEvent: (id, expectedRevision) => impl().restoreEvent(id, expectedRevision),
  listRevisions: (eventId) => impl().listRevisions(eventId),
  importEvents: (projectId, rows) => impl().importEvents(projectId, rows),
};
