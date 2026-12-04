// 僅開發用：記憶體假資料層，模擬資料庫端會強制的規則。正式建置不得包含。
// 狀態存在 localStorage，所以開兩個瀏覽器視窗操作的是同一份資料，可以驗證版本衝突。
// 目前使用者與模擬模式存在 sessionStorage，每個視窗可以各自切換身分。

import { ApiError } from '../api/errors';
import type { Api } from '../api';
import { FUTURE_DAYS_ALLOWED, LIMITS } from '../config';
import { addDays, todayLocal } from '../lib/dates';
import { duplicateKey } from '../lib/exchange';
import type {
  Category,
  DateString,
  DevControls,
  DevMode,
  EventInput,
  EventQuery,
  EventRecord,
  EventRevision,
  EventSnapshot,
  ImportResult,
  ImportRow,
  Profile,
  Project,
  RowError,
  Tag,
  ChangeType,
} from '../types';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MockOptions {
  store?: KeyValueStore;
  sessionStore?: KeyValueStore;
  /** 每次呼叫的模擬延遲（毫秒）。 */
  delayMs?: number;
  today?: () => DateString;
}

const STATE_KEY = 'project_board_dev_state_v2';
const USER_KEY = 'project_board_dev_user';
const MODE_KEY = 'project_board_dev_mode';
const SLOW_DELAY_MS = 1500;

export const DEV_USERS: Profile[] = [
  { id: 'u-alice', display_name: 'Alice', role: 'member', status: 'approved' },
  { id: 'u-bob', display_name: 'Bob', role: 'member', status: 'approved' },
  { id: 'u-carol', display_name: 'Carol', role: 'member', status: 'approved' },
  { id: 'u-dave', display_name: 'Dave', role: 'member', status: 'approved' },
  { id: 'u-mia', display_name: 'Mia（管理者）', role: 'admin', status: 'approved' },
  { id: 'u-zed', display_name: 'Zed（已停用）', role: 'member', status: 'disabled' },
];

export const DEV_PROJECTS: Project[] = [
  { id: 'p-board', name: 'Project Board' },
  { id: 'p-ops', name: '維運平台' },
];

/** project 成員（多對多）。Bob、Dave 只在 Project Board；維運平台只有 Alice、Carol、Mia。 */
const MEMBERS: Record<string, string[]> = {
  'p-board': ['u-alice', 'u-bob', 'u-carol', 'u-dave', 'u-mia', 'u-zed'],
  'p-ops': ['u-alice', 'u-carol', 'u-mia'],
};

const CATEGORIES: Category[] = [
  { id: 'c-dev', name: '開發', color: '#0e7c86', sort_order: 1, is_active: true },
  { id: 'c-meeting', name: '會議', color: '#3b6fd4', sort_order: 2, is_active: true },
  { id: 'c-research', name: '研究', color: '#8a5cc2', sort_order: 3, is_active: true },
  { id: 'c-doc', name: '文件', color: '#d98a1f', sort_order: 4, is_active: true },
  { id: 'c-debug', name: '除錯', color: '#c4493f', sort_order: 5, is_active: true },
  { id: 'c-old', name: '舊類別', color: '#8c8c8c', sort_order: 6, is_active: false },
];

interface State {
  next_id: number;
  events: EventRecord[];
  tags: Tag[];
  revisions: EventRevision[];
}

const validation = (message: string, details: RowError[] = []) => new ApiError('validation', message, details);

function newId(state: State, prefix: string): string {
  const id = `${prefix}-${state.next_id}`;
  state.next_id += 1;
  return id;
}

function categoryName(categoryId: string | null, custom: string | null): string | null {
  if (categoryId !== null) return CATEGORIES.find((c) => c.id === categoryId)?.name ?? null;
  return custom;
}

function snapshotOf(state: State, event: EventRecord): EventSnapshot {
  return {
    event_date: event.event_date,
    what: event.what,
    result: event.result,
    motivation: event.motivation,
    category: categoryName(event.category_id, event.category_custom),
    tags: event.tag_ids.flatMap((id) => state.tags.find((t) => t.id === id)?.name ?? []),
  };
}

function pushRevision(state: State, event: EventRecord, change: ChangeType, actor: string, now: string): void {
  state.revisions.push({
    id: newId(state, 'rev'),
    event_id: event.id,
    revision: event.revision,
    change_type: change,
    changed_at: now,
    changed_by: actor,
    snapshot: snapshotOf(state, event),
  });
}

/** 資料庫端的欄位約束。existingCategoryId：修改時允許保留原本已停用的類別。 */
function assertValidInput(input: EventInput, today: DateString, existingCategoryId: string | null): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.event_date) || Number.isNaN(Date.parse(`${input.event_date}T00:00:00Z`))) {
    throw validation('日期格式錯誤');
  }
  if (input.event_date > addDays(today, FUTURE_DAYS_ALLOWED)) throw validation('日期不可晚於今天');
  if (input.what.trim() === '') throw validation('「做了什麼」為必填');
  if (input.what.length > LIMITS.what) throw validation('「做了什麼」太長');
  if (input.result.length > LIMITS.result) throw validation('「成果」太長');
  if (input.motivation.length > LIMITS.motivation) throw validation('「動機」太長');
  if (input.category_id !== null && input.category_custom !== null) throw validation('類別不可同時有固定與自行輸入');
  if (input.category_id !== null) {
    const category = CATEGORIES.find((c) => c.id === input.category_id);
    if (!category || (!category.is_active && input.category_id !== existingCategoryId)) {
      throw validation('類別不存在或已停用');
    }
  }
  if (input.category_custom !== null) {
    if (input.category_custom.trim() === '') throw validation('類別不可只有空白');
    if (input.category_custom.length > LIMITS.category_custom) throw validation('類別太長');
  }
  for (const name of input.tag_names) {
    if (name.trim() === '' || name.length > LIMITS.tag_name) throw validation('tag 名稱不合法');
  }
}

/** 事件只能掛擁有者自己的 tag：以名稱找擁有者的 tag，沒有就替擁有者建立。 */
function resolveOwnTagIds(state: State, owner: string, names: readonly string[]): string[] {
  const ids: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    let tag = state.tags.find((t) => t.user_id === owner && t.name.toLowerCase() === name.toLowerCase());
    if (!tag) {
      tag = { id: newId(state, 'tag'), user_id: owner, name };
      state.tags.push(tag);
    }
    if (!ids.includes(tag.id)) ids.push(tag.id);
  }
  return ids;
}

function isMember(projectId: string, userId: string): boolean {
  return (MEMBERS[projectId] ?? []).includes(userId);
}

/** 不是成員一律 forbidden：資料庫端 RLS 的對應。 */
function assertMember(projectId: string, userId: string): void {
  if (!isMember(projectId, userId)) throw new ApiError('forbidden', '你不在這個 project');
}

function createEventIn(
  state: State,
  actor: string,
  projectId: string,
  input: EventInput,
  now: string,
  today: DateString,
): EventRecord {
  assertMember(projectId, actor);
  assertValidInput(input, today, null);
  const event: EventRecord = {
    id: newId(state, 'ev'),
    project_id: projectId,
    user_id: actor,
    event_date: input.event_date,
    what: input.what,
    result: input.result,
    motivation: input.motivation,
    category_id: input.category_id,
    category_custom: input.category_custom === null ? null : input.category_custom.trim(),
    revision: 1,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    tag_ids: resolveOwnTagIds(state, actor, input.tag_names),
  };
  state.events.push(event);
  pushRevision(state, event, 'create', actor, now);
  return event;
}

/** 讀得到才算存在：別人已刪除的事件對你等於不存在。 */
function findReadable(state: State, actor: string, id: string): EventRecord {
  const event = state.events.find((e) => e.id === id);
  if (!event || !isMember(event.project_id, actor) || (event.deleted_at !== null && event.user_id !== actor)) throw new ApiError('not_found', '找不到事件');
  return event;
}

function findOwn(state: State, actor: string, id: string, expectedRevision: number): EventRecord {
  const event = findReadable(state, actor, id);
  if (event.user_id !== actor) throw new ApiError('forbidden', '只能修改自己的事件');
  if (event.revision !== expectedRevision) throw new ApiError('version_conflict', '版本已變動');
  return event;
}

function updateEventIn(
  state: State,
  actor: string,
  id: string,
  expectedRevision: number,
  input: EventInput,
  now: string,
  today: DateString,
): EventRecord {
  const event = findOwn(state, actor, id, expectedRevision);
  if (event.deleted_at !== null) throw validation('已刪除的事件要先還原才能修改');
  assertValidInput(input, today, event.category_id);

  const tagIds = resolveOwnTagIds(state, actor, input.tag_names);
  const custom = input.category_custom === null ? null : input.category_custom.trim();
  const unchanged =
    event.event_date === input.event_date &&
    event.what === input.what &&
    event.result === input.result &&
    event.motivation === input.motivation &&
    event.category_id === input.category_id &&
    event.category_custom === custom &&
    event.tag_ids.length === tagIds.length &&
    tagIds.every((tagId) => event.tag_ids.includes(tagId));
  if (unchanged) return event; // 內容沒變不產生新版本

  Object.assign(event, {
    event_date: input.event_date,
    what: input.what,
    result: input.result,
    motivation: input.motivation,
    category_id: input.category_id,
    category_custom: custom,
    tag_ids: tagIds,
    revision: event.revision + 1,
    updated_at: now,
  });
  pushRevision(state, event, 'update', actor, now);
  return event;
}

function setDeletedIn(
  state: State,
  actor: string,
  id: string,
  expectedRevision: number,
  deleted: boolean,
  now: string,
): EventRecord {
  const event = findOwn(state, actor, id, expectedRevision);
  if (deleted === (event.deleted_at !== null)) {
    throw validation(deleted ? '事件已經是刪除狀態' : '事件沒有被刪除');
  }
  event.deleted_at = deleted ? now : null;
  event.revision += 1;
  event.updated_at = now;
  pushRevision(state, event, deleted ? 'delete' : 'restore', actor, now);
  return event;
}

function importRowToInput(row: ImportRow): EventInput {
  const text = row.category.trim();
  const fixed = CATEGORIES.find((c) => c.is_active && c.name.toLowerCase() === text.toLowerCase());
  return {
    event_date: row.event_date,
    what: row.what,
    result: row.result,
    motivation: row.motivation,
    category_id: fixed ? fixed.id : null,
    category_custom: fixed || text === '' ? null : text,
    tag_names: row.tags,
  };
}

function importEventsIn(
  state: State,
  actor: string,
  projectId: string,
  rows: readonly ImportRow[],
  now: string,
  today: DateString,
): ImportResult {
  assertMember(projectId, actor);
  const errors: RowError[] = [];
  const inputs = rows.map((row, index) => {
    const input = importRowToInput(row);
    try {
      assertValidInput(input, today, null);
    } catch (error) {
      errors.push({ row: index + 1, message: error instanceof Error ? error.message : '資料不合法' });
    }
    return { row, input };
  });
  if (errors.length > 0) throw validation('匯入內容有錯誤，整批未寫入', errors);

  const seen = new Set<string>(
    state.events
      .filter((e) => e.user_id === actor && e.project_id === projectId && e.deleted_at === null)
      .map((e) =>
        duplicateKey({
          event_date: e.event_date,
          what: e.what,
          result: e.result,
          motivation: e.motivation,
          category: categoryName(e.category_id, e.category_custom) ?? '',
          tags: [],
        }),
      ),
  );
  let created = 0;
  let skipped = 0;
  for (const { row, input } of inputs) {
    const key = duplicateKey(row);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    createEventIn(state, actor, projectId, input, now, today);
    created += 1;
  }
  return { created, skipped_duplicates: skipped };
}

// ---- 初始資料 ----

const LONG_TEXT = '很長的說明文字，用來測試換行與截斷。'.repeat(100);

interface SeedEvent {
  /** 沒寫就是 p-board。 */
  project?: string;
  user: string;
  daysAgo: number;
  what: string;
  result?: string;
  motivation?: string;
  category?: string; // 固定類別名稱
  custom?: string;
  tags?: string[];
}

const SEED_EVENTS: SeedEvent[] = [
  { user: 'u-alice', daysAgo: 85, what: '建立專案骨架', result: 'Vite + React 可啟動', motivation: '先有可跑的基礎', category: '開發', tags: ['frontend'] },
  { user: 'u-alice', daysAgo: 70, what: '研究時間軸套件', result: '決定自繪', motivation: '需要凍結欄位與合併標記', category: '研究', tags: ['報告'] },
  { user: 'u-alice', daysAgo: 52, what: '撰寫權限規則文件', category: '文件' },
  { user: 'u-alice', daysAgo: 40, what: '與 Leader 對齊需求', result: '確認管理者不改別人事件', category: '會議', tags: ['報告'] },
  { user: 'u-alice', daysAgo: 21, what: LONG_TEXT, result: LONG_TEXT, motivation: LONG_TEXT, category: '文件' },
  { user: 'u-alice', daysAgo: 14, what: '時間軸原型', result: '凍結欄位可用', category: '開發', tags: ['frontend'] },
  { user: 'u-alice', daysAgo: 13, what: '合併標記演算法', result: '縮放後展開', category: '開發', tags: ['frontend'] },
  { user: 'u-alice', daysAgo: 13, what: '合併標記單元測試', category: '開發' },
  { user: 'u-alice', daysAgo: 12, what: '修正日期時區問題', result: '改用字串運算', motivation: '負時區會差一天', category: '除錯', tags: ['frontend'] },
  { user: 'u-alice', daysAgo: 11, what: '整理篩選條件', custom: '設計' },
  { user: 'u-alice', daysAgo: 10, what: '側邊選單', category: '開發', tags: ['frontend'] },
  { user: 'u-alice', daysAgo: 3, what: '匯入匯出格式討論', category: '會議' },
  { user: 'u-alice', daysAgo: 2, what: '誤建立的事件', result: '之後標記刪除', category: '開發' },
  { user: 'u-bob', daysAgo: 80, what: '設計資料表', result: 'events、tags、revisions', category: '開發', tags: ['backend'] },
  { user: 'u-bob', daysAgo: 60, what: '規劃 RLS 政策', motivation: '前端不是安全邊界', category: '研究', tags: ['backend', '報告'] },
  { user: 'u-bob', daysAgo: 45, what: '備份腳本草稿', custom: '維運', tags: ['backend'] },
  { user: 'u-bob', daysAgo: 30, what: '版本衝突測試', result: '後存的人被拒絕', category: '除錯' },
  { user: 'u-bob', daysAgo: 9, what: '週會報告', category: '會議', tags: ['報告'] },
  { user: 'u-bob', daysAgo: 2, what: '舊類別的事件', category: '開發' }, // 建立後改掛已停用的類別，見 seedState
  { user: 'u-bob', daysAgo: 5, what: 'Bob 刪除的事件（別人看不到）', category: '開發' },
  { user: 'u-carol', daysAgo: 75, what: '訪談使用者', category: '研究', tags: ['frontend'] },
  { user: 'u-carol', daysAgo: 74, what: '整理訪談記錄', category: '文件' },
  { user: 'u-carol', daysAgo: 73, what: '提出改善清單', category: '文件' },
  { user: 'u-carol', daysAgo: 35, what: '支援客戶問題', custom: '支援客戶', tags: ['報告'] },
  { user: 'u-carol', daysAgo: 34, what: '客戶環境除錯', category: '除錯' },
  { user: 'u-carol', daysAgo: 5, what: '設計稿檢查', custom: '設計', tags: ['frontend'] },
  { user: 'u-dave', daysAgo: 50, what: '評估部署方式', category: '研究' },
  { user: 'u-dave', daysAgo: 20, what: 'GitHub Pages 部署流程', category: '文件' },
  { user: 'u-mia', daysAgo: 60, what: '審核第一批帳號', custom: '管理' },
  { user: 'u-mia', daysAgo: 25, what: '調整固定類別清單', custom: '管理' },
  { user: 'u-mia', daysAgo: 1, what: '管理者自己的事件', category: '會議' },
  { project: 'p-ops', user: 'u-alice', daysAgo: 30, what: '建立監控儀表板', result: '三個主要指標上線', category: '開發', tags: ['backend'] },
  { project: 'p-ops', user: 'u-alice', daysAgo: 6, what: '值班交接整理', category: '文件' },
  { project: 'p-ops', user: 'u-carol', daysAgo: 20, what: '處理告警誤報', result: '調整門檻', motivation: '減少半夜誤叫', category: '除錯' },
  { project: 'p-ops', user: 'u-carol', daysAgo: 4, what: '客戶環境巡檢', custom: '維運' },
  { project: 'p-ops', user: 'u-mia', daysAgo: 15, what: '核准維運平台成員', custom: '管理' },
];

function seedState(today: DateString): State {
  const state: State = { next_id: 1, events: [], tags: [], revisions: [] };
  const created: EventRecord[] = [];
  for (const item of SEED_EVENTS) {
    const date = addDays(today, -item.daysAgo);
    const category = CATEGORIES.find((c) => c.name === item.category);
    created.push(
      createEventIn(
        state,
        item.user,
        item.project ?? 'p-board',
        {
          event_date: date,
          what: item.what,
          result: item.result ?? '',
          motivation: item.motivation ?? '',
          category_id: category?.id ?? null,
          category_custom: item.custom ?? null,
          tag_names: item.tags ?? [],
        },
        `${date}T09:30:00.000Z`,
        today,
      ),
    );
  }
  const byWhat = (what: string): EventRecord => {
    const found = created.find((e) => e.what === what);
    if (!found) throw new Error(`seed: ${what}`);
    return found;
  };
  const later = (days: number) => `${addDays(today, -days)}T15:00:00.000Z`;

  // 多個版本：時間軸原型改了兩次
  const proto = byWhat('時間軸原型');
  const protoInput = (patch: Partial<EventInput>): EventInput => ({
    event_date: proto.event_date,
    what: proto.what,
    result: proto.result,
    motivation: proto.motivation,
    category_id: proto.category_id,
    category_custom: null,
    tag_names: ['frontend'],
    ...patch,
  });
  updateEventIn(state, 'u-alice', proto.id, 1, protoInput({ result: '凍結欄位可用，縮放待做' }), later(13), today);
  updateEventIn(state, 'u-alice', proto.id, 2, protoInput({ result: '凍結欄位、縮放、合併都可用', motivation: '先證明做得到' }), later(12), today);

  // 已停用的固定類別不能再選，但已使用的事件保持不變：只能在初始資料直接指定。
  byWhat('舊類別的事件').category_id = 'c-old';

  const mistaken = byWhat('誤建立的事件');
  setDeletedIn(state, 'u-alice', mistaken.id, 1, true, later(1));
  const bobDeleted = byWhat('Bob 刪除的事件（別人看不到）');
  setDeletedIn(state, 'u-bob', bobDeleted.id, 1, true, later(4));
  return state;
}

// ---- API 與控制項 ----

function browserStore(kind: 'local' | 'session'): KeyValueStore {
  return kind === 'local' ? window.localStorage : window.sessionStorage;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createMockApi(options: MockOptions = {}): { api: Api; controls: DevControls } {
  const store = options.store ?? browserStore('local');
  const sessionStore = options.sessionStore ?? browserStore('session');
  const delayMs = options.delayMs ?? 120;
  const getToday = options.today ?? todayLocal;

  const load = (): State => {
    const raw = store.getItem(STATE_KEY);
    if (raw !== null) return JSON.parse(raw) as State;
    const fresh = seedState(getToday());
    store.setItem(STATE_KEY, JSON.stringify(fresh));
    return fresh;
  };
  const getUserId = (): string => sessionStore.getItem(USER_KEY) ?? 'u-alice';
  const getMode = (): DevMode => (sessionStore.getItem(MODE_KEY) as DevMode | null) ?? 'normal';

  /** 讀寫都經過這裡：模擬延遲與失敗。寫入在函式成功後才存檔，失敗不留下半套資料。 */
  async function run<T>(write: boolean, fn: (state: State, actor: string, now: string, today: DateString) => T): Promise<T> {
    const mode = getMode();
    await sleep(mode === 'slow' ? SLOW_DELAY_MS : delayMs);
    if (mode === 'error') throw new ApiError('network', '模擬的連線失敗');
    const state = load();
    const result = fn(state, getUserId(), new Date().toISOString(), getToday());
    if (write) store.setItem(STATE_KEY, JSON.stringify(state));
    return result;
  }

  const api: Api = {
    getCurrentUser: () =>
      run(false, (_s, actor) => {
        const me = DEV_USERS.find((u) => u.id === actor);
        if (!me || me.status !== 'approved') throw new ApiError('forbidden', '帳號無法使用');
        return me;
      }),
    listMyProjects: () =>
      run(false, (_s, actor) => DEV_PROJECTS.filter((p) => isMember(p.id, actor)).map((p) => ({ ...p }))),
    listUsers: (projectId) =>
      run(false, (_s, actor) => {
        assertMember(projectId, actor);
        return DEV_USERS.filter((u) => u.status === 'approved' && isMember(projectId, u.id));
      }),
    listCategories: () => run(false, () => CATEGORIES.map((c) => ({ ...c }))),
    listTags: () => run(false, (state) => state.tags.map((t) => ({ ...t }))),
    listEvents: (query: EventQuery) =>
      run(false, (state, actor) => {
        assertMember(query.project_id, actor);
        if (getMode() === 'empty') return [];
        return state.events
          .filter(
            (e) =>
              e.project_id === query.project_id &&
              e.event_date >= query.from &&
              e.event_date <= query.to &&
              (e.deleted_at === null || (e.user_id === actor && query.include_own_deleted)),
          )
          .map((e) => ({ ...e, tag_ids: [...e.tag_ids] }));
      }),
    createEvent: (projectId, input) =>
      run(true, (state, actor, now, today) => ({ ...createEventIn(state, actor, projectId, input, now, today) })),
    updateEvent: (id, expectedRevision, input) =>
      run(true, (state, actor, now, today) => ({ ...updateEventIn(state, actor, id, expectedRevision, input, now, today) })),
    deleteEvent: (id, expectedRevision) =>
      run(true, (state, actor, now) => ({ ...setDeletedIn(state, actor, id, expectedRevision, true, now) })),
    restoreEvent: (id, expectedRevision) =>
      run(true, (state, actor, now) => ({ ...setDeletedIn(state, actor, id, expectedRevision, false, now) })),
    listRevisions: (eventId) =>
      run(false, (state, actor) => {
        findReadable(state, actor, eventId);
        return state.revisions.filter((r) => r.event_id === eventId).sort((a, b) => b.revision - a.revision);
      }),
    importEvents: (projectId, rows) =>
      run(true, (state, actor, now, today) => importEventsIn(state, actor, projectId, rows, now, today)),
  };

  const controls: DevControls = {
    users: DEV_USERS.filter((u) => u.status === 'approved'),
    getCurrentUserId: getUserId,
    setCurrentUserId: (id) => sessionStore.setItem(USER_KEY, id),
    getMode,
    setMode: (mode) => sessionStore.setItem(MODE_KEY, mode),
    resetData: () => store.removeItem(STATE_KEY),
  };

  return { api, controls };
}
