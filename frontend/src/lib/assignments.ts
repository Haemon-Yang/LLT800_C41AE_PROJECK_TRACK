// 指派檢視的純邏輯：狀態定義、逾期判斷、泳道配置、排序、連結檢查。
// 規格見 docs/requirements.md（指派與狀態）。事件轉成指派、誰能改什麼（畫面說明用，真正的限制在資料庫）。

import { dateToDayNumber } from './dates';
import type { AgileStatus, BasicStatus, DateString, EventLink, EventRecord, EventRow } from '../types';

// 狀態型別定義在 types.ts（事件本身也有這兩個欄位），這裡轉出給指派檢視用。
export type { AgileStatus, BasicStatus };

export interface StatusStyle<T extends string> {
  id: T;
  label: string;
  /** 對應 Icon 的名稱，狀態不只靠顏色區分。 */
  icon: 'circle' | 'progress' | 'check' | 'flag' | 'clock' | 'lock';
  color: string;
}

export const BASIC_STATUSES: readonly StatusStyle<BasicStatus>[] = [
  { id: 'todo', label: 'To Do', icon: 'circle', color: '#6b7280' },
  { id: 'doing', label: 'Doing', icon: 'progress', color: '#0e7c86' },
  { id: 'done', label: 'Done', icon: 'check', color: '#3f8f4f' },
];

export const AGILE_STATUSES: readonly StatusStyle<AgileStatus>[] = [
  { id: 'new', label: 'New', icon: 'flag', color: '#6b7fb8' },
  { id: 'active', label: 'Active', icon: 'clock', color: '#d4881c' },
  { id: 'resolved', label: 'Resolved', icon: 'check', color: '#3f8f4f' },
  { id: 'closed', label: 'Closed', icon: 'lock', color: '#5b6475' },
];

export type AssignmentLink = EventLink;

export interface Assignment {
  id: string;
  title: string;
  detail: string;
  /** 指派人（lead），也是這筆事件的擁有者。 */
  assigner_id: string;
  assignee_id: string;
  /** 指派當天（使用者本機日期）。改派給別人時重新記錄。 */
  assigned_date: DateString;
  start_date: DateString;
  due_date: DateString;
  status_basic: BasicStatus;
  status_agile: AgileStatus;
  /** lead 把全權交給被指派人：被指派人可改所有欄位。 */
  full_control: boolean;
  links: AssignmentLink[];
  /** 事件的版本號；改狀態、改派等操作要帶。範例資料沒有，就不顯示操作。 */
  revision?: number;
}

/** 指派事件的內容。沒有期限的指派，期限當作開始日（畫面上是單日事項）。 */
export function eventToAssignment(e: EventRecord): Assignment | null {
  if (e.assignee_id === null || e.assigned_date === null || e.deleted_at !== null) return null;
  const detail = [e.result === '' ? '' : `成果：${e.result}`, e.motivation === '' ? '' : `動機：${e.motivation}`]
    .filter((line) => line !== '')
    .join('\n');
  return {
    id: e.id,
    title: e.title === '' ? e.what : e.title,
    detail,
    assigner_id: e.user_id,
    assignee_id: e.assignee_id,
    assigned_date: e.assigned_date,
    start_date: e.event_date,
    due_date: e.due_date ?? e.event_date,
    status_basic: e.status_basic,
    status_agile: e.status_agile,
    full_control: e.full_control,
    links: e.links,
    revision: e.revision,
  };
}

export function assignmentsFromEvents(events: readonly EventRecord[]): Assignment[] {
  return events.flatMap((e) => {
    const a = eventToAssignment(e);
    return a ? [a] : [];
  });
}

export interface EventAccess {
  /** 內容、日期、Agile 狀態：擁有者，或獲得全權交付的被指派人。 */
  content: boolean;
  /** Basic 狀態：擁有者或被指派人。 */
  basic: boolean;
  /** 刪除、改派、全權交付：只有擁有者。 */
  manage: boolean;
}

export function eventAccess(e: Pick<EventRow, 'user_id' | 'assignee_id' | 'full_control'>, meId: string): EventAccess {
  const owner = e.user_id === meId;
  const assignee = e.assignee_id === meId;
  return { content: owner || (assignee && e.full_control), basic: owner || assignee, manage: owner };
}

export function basicStyle(id: BasicStatus): StatusStyle<BasicStatus> {
  return BASIC_STATUSES.find((s) => s.id === id) ?? BASIC_STATUSES[0]!;
}

export function agileStyle(id: AgileStatus): StatusStyle<AgileStatus> {
  return AGILE_STATUSES.find((s) => s.id === id) ?? AGILE_STATUSES[0]!;
}

/** 期限已過且執行者還沒完成。 */
export function isOverdue(item: Assignment, today: DateString): boolean {
  return item.status_basic !== 'done' && item.due_date < today;
}

/** 距離期限的天數：今天到期為 0，已過為負。 */
export function daysUntilDue(item: Assignment, today: DateString): number {
  return dateToDayNumber(item.due_date) - dateToDayNumber(today);
}

/** 未完成且在 SOON_DAYS 天內到期（含今天）。 */
export const SOON_DAYS = 3;
export function isDueSoon(item: Assignment, today: DateString): boolean {
  const days = daysUntilDue(item, today);
  return item.status_basic !== 'done' && days >= 0 && days <= SOON_DAYS;
}

export type QuickFilter = 'all' | 'doing' | 'done' | 'overdue' | 'soon';

export function matchesQuick(item: Assignment, filter: QuickFilter, today: DateString): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'doing':
      return item.status_basic === 'doing';
    case 'done':
      return item.status_basic === 'done';
    case 'overdue':
      return isOverdue(item, today);
    case 'soon':
      return isDueSoon(item, today);
  }
}

export function countByQuick(items: readonly Assignment[], today: DateString): Record<QuickFilter, number> {
  const counts: Record<QuickFilter, number> = { all: items.length, doing: 0, done: 0, overdue: 0, soon: 0 };
  for (const item of items) {
    if (item.status_basic === 'doing') counts.doing += 1;
    if (item.status_basic === 'done') counts.done += 1;
    if (isOverdue(item, today)) counts.overdue += 1;
    if (isDueSoon(item, today)) counts.soon += 1;
  }
  return counts;
}

/**
 * 同一個人的多筆事項期間重疊時，分到不同泳道（由上往下），避免標記疊在一起。
 * 依開始日排序，放進第一個「前一筆已結束」的泳道。回傳每筆的泳道與泳道數。
 */
export function assignLanes(items: readonly Assignment[]): { lanes: Map<string, number>; laneCount: number } {
  const sorted = [...items].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.due_date.localeCompare(b.due_date) || a.id.localeCompare(b.id));
  const laneEnds: DateString[] = [];
  const lanes = new Map<string, number>();
  for (const item of sorted) {
    let lane = laneEnds.findIndex((end) => end < item.start_date);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.due_date);
    } else {
      laneEnds[lane] = item.due_date;
    }
    lanes.set(item.id, lane);
  }
  return { lanes, laneCount: Math.max(1, laneEnds.length) };
}

/** 時間軸顯示範圍：涵蓋所有事項與今天，前後各留 padDays 天。 */
export function timelineRange(items: readonly Assignment[], today: DateString, padDays: number): { from: DateString; to: DateString } {
  const dates = [today, ...items.flatMap((i) => [i.start_date, i.due_date])].sort();
  const first = dates[0] ?? today;
  const last = dates[dates.length - 1] ?? today;
  const from = dateToDayNumber(first) - padDays;
  const to = dateToDayNumber(last) + padDays;
  return { from: dayToDate(from), to: dayToDate(to) };
}

function dayToDate(dayNumber: number): DateString {
  const d = new Date(dayNumber * 86_400_000);
  const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export type SortKey = 'title' | 'assignee' | 'assigner' | 'assigned' | 'start' | 'due' | 'basic' | 'agile';

export function sortAssignments(
  items: readonly Assignment[],
  key: SortKey,
  direction: 'asc' | 'desc',
  nameOf: (userId: string) => string,
): Assignment[] {
  const value = (item: Assignment): string => {
    switch (key) {
      case 'title':
        return item.title;
      case 'assignee':
        return nameOf(item.assignee_id);
      case 'assigner':
        return nameOf(item.assigner_id);
      case 'assigned':
        return item.assigned_date;
      case 'start':
        return item.start_date;
      case 'due':
        return item.due_date;
      case 'basic':
        return String(BASIC_STATUSES.findIndex((s) => s.id === item.status_basic));
      case 'agile':
        return String(AGILE_STATUSES.findIndex((s) => s.id === item.status_agile));
    }
  };
  const sign = direction === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => sign * value(a).localeCompare(value(b), 'zh-TW') || a.id.localeCompare(b.id));
}

/** 連結只接受 http(s)，擋掉 javascript: 等可執行的網址。 */
export function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** 這筆事項各欄位誰能改（只是畫面說明；真正的限制在資料庫）。 */
export function editRules(item: Assignment): { basic: string; agile: string; content: string } {
  return item.full_control
    ? { basic: '被指派人、指派人', agile: '被指派人、指派人（已全權交付）', content: '被指派人、指派人（已全權交付）' }
    : { basic: '被指派人、指派人', agile: '只有指派人', content: '只有指派人' };
}

export interface AssignFilters {
  /** 空字串代表不限。期間與事項的 [開始, 期限] 有重疊就算符合。 */
  from: DateString | '';
  to: DateString | '';
  /** 指派日期的範圍（含頭尾），空字串代表不限。 */
  assigned_from: DateString | '';
  assigned_to: DateString | '';
  assigner_ids: string[];
  assignee_ids: string[];
  basic: BasicStatus[];
  agile: AgileStatus[];
  text: string;
}

export function defaultAssignFilters(): AssignFilters {
  return { from: '', to: '', assigned_from: '', assigned_to: '', assigner_ids: [], assignee_ids: [], basic: [], agile: [], text: '' };
}

export function isDefaultAssignFilters(f: AssignFilters): boolean {
  return (
    f.from === '' && f.to === '' && f.assigned_from === '' && f.assigned_to === '' &&
    f.assigner_ids.length === 0 && f.assignee_ids.length === 0 &&
    f.basic.length === 0 && f.agile.length === 0 && f.text.trim() === ''
  );
}

export function applyAssignFilters(items: readonly Assignment[], f: AssignFilters): Assignment[] {
  const text = f.text.trim().toLowerCase();
  return items.filter((item) => {
    if (f.from !== '' && item.due_date < f.from) return false;
    if (f.to !== '' && item.start_date > f.to) return false;
    if (f.assigned_from !== '' && item.assigned_date < f.assigned_from) return false;
    if (f.assigned_to !== '' && item.assigned_date > f.assigned_to) return false;
    if (f.assigner_ids.length > 0 && !f.assigner_ids.includes(item.assigner_id)) return false;
    if (f.assignee_ids.length > 0 && !f.assignee_ids.includes(item.assignee_id)) return false;
    if (f.basic.length > 0 && !f.basic.includes(item.status_basic)) return false;
    if (f.agile.length > 0 && !f.agile.includes(item.status_agile)) return false;
    if (text !== '' && !`${item.title}\n${item.detail}`.toLowerCase().includes(text)) return false;
    return true;
  });
}

/** 關係圖上的一個聚焦點：只給指派人＝該人指派出去的；只給被指派人＝指派給該人的；兩個都給＝這條線。 */
export interface GraphFocus {
  assigner?: string;
  assignee?: string;
}

export function focusMatchesPair(focus: GraphFocus, assigner: string, assignee: string): boolean {
  return (focus.assigner === undefined || focus.assigner === assigner) && (focus.assignee === undefined || focus.assignee === assignee);
}

export function sameFocus(a: GraphFocus, b: GraphFocus): boolean {
  return a.assigner === b.assigner && a.assignee === b.assignee;
}

/** 可多選：沒有選任何聚焦點＝全部；選了多個＝符合其中任何一個。 */
export function matchesFocus(item: Assignment, focuses: readonly GraphFocus[]): boolean {
  return focuses.length === 0 || focuses.some((f) => focusMatchesPair(f, item.assigner_id, item.assignee_id));
}

/** 點一下加入聚焦，再點一次移除。 */
export function toggleFocus(focuses: readonly GraphFocus[], next: GraphFocus): GraphFocus[] {
  return focuses.some((f) => sameFocus(f, next)) ? focuses.filter((f) => !sameFocus(f, next)) : [...focuses, next];
}

export interface GraphEdge {
  assigner: string;
  assignee: string;
  count: number;
  overdue: number;
}

export interface GraphNode {
  id: string;
  count: number;
  overdue: number;
  basic: Record<BasicStatus, number>;
}

/** 左邊是指派人、右邊是被指派人；同一個人兩邊都可能出現。 */
export function buildGraph(items: readonly Assignment[], today: DateString): { assigners: GraphNode[]; assignees: GraphNode[]; edges: GraphEdge[] } {
  const edgeMap = new Map<string, GraphEdge>();
  const left = new Map<string, GraphNode>();
  const right = new Map<string, GraphNode>();
  const bump = (map: Map<string, GraphNode>, id: string, item: Assignment) => {
    const node = map.get(id) ?? { id, count: 0, overdue: 0, basic: { todo: 0, doing: 0, done: 0 } };
    node.count += 1;
    node.basic[item.status_basic] += 1;
    if (isOverdue(item, today)) node.overdue += 1;
    map.set(id, node);
  };
  for (const item of items) {
    const key = `${item.assigner_id}\u0000${item.assignee_id}`;
    const edge = edgeMap.get(key) ?? { assigner: item.assigner_id, assignee: item.assignee_id, count: 0, overdue: 0 };
    edge.count += 1;
    if (isOverdue(item, today)) edge.overdue += 1;
    edgeMap.set(key, edge);
    bump(left, item.assigner_id, item);
    bump(right, item.assignee_id, item);
  }
  return { assigners: [...left.values()], assignees: [...right.values()], edges: [...edgeMap.values()] };
}
