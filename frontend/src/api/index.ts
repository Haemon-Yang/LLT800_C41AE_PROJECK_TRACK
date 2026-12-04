// 前端唯一的資料存取入口。元件只呼叫這裡的 api，不碰任何實作。
// 階段 1：實作是記憶體假資料（src/dev/mock.ts，僅開發用）。階段 2 換成 Supabase，這個介面不變。

import type {
  Category,
  DevControls,
  EventInput,
  EventQuery,
  EventRecord,
  EventRevision,
  ImportResult,
  ImportRow,
  Profile,
  Project,
  Tag,
} from '../types';

export interface Api {
  /** 目前登入者。 */
  getCurrentUser(): Promise<Profile>;
  /** 目前登入者所屬的 project（只有成員看得到）。 */
  listMyProjects(): Promise<Project[]>;
  /** 指定 project 的成員（已核准、可顯示在時間軸上）。不是成員時丟出 forbidden。 */
  listUsers(projectId: string): Promise<Profile[]>;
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
  /** 全部成功或全部不變。只建立匯入者本人的事件。 */
  importEvents(projectId: string, rows: readonly ImportRow[]): Promise<ImportResult>;
}

let current: Api | null = null;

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

/**
 * 啟動時呼叫一次。開發模式載入記憶體假資料並回傳開發用控制項；
 * 正式建置沒有假資料，在階段 2 接上 Supabase 之前會直接失敗，不會悄悄用假資料。
 * `import.meta.env.DEV` 在正式建置會被替換成 false，下面的動態載入因此不會進入產出檔。
 */
export async function initApi(): Promise<DevControls | null> {
  if (import.meta.env.DEV) {
    const { createMockApi } = await import('../dev/mock');
    const mock = createMockApi();
    current = mock.api;
    return mock.controls;
  }
  throw new Error('正式資料服務尚未接上（階段 2）');
}
