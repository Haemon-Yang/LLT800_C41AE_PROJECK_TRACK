// 篩選條件與套用。同一份條件同時作用於時間軸與表格。純函式。
// 日期範圍與「顯示自己已刪除」由 API 查詢處理，其餘在這裡對已載入的事件套用。

import { DEFAULT_RANGE_DAYS } from '../config';
import { addDays, dateToDayNumber } from './dates';
import { categoryLabel } from './draft';
import type { Category, DateString, EventRecord, Tag } from '../types';

export interface Filters {
  from: DateString;
  to: DateString;
  /** 空陣列代表不限。 */
  user_ids: string[];
  /** 類別名稱（固定與自行輸入合併，不分大小寫）。 */
  categories: string[];
  /** tag 名稱（依名稱合併，不分大小寫）。 */
  tags: string[];
  text: string;
  show_deleted: boolean;
}

export function defaultFilters(today: DateString): Filters {
  return {
    from: addDays(today, -(DEFAULT_RANGE_DAYS - 1)),
    to: today,
    user_ids: [],
    categories: [],
    tags: [],
    text: '',
    show_deleted: false,
  };
}

function validDateOr(value: string | null, fallback: DateString): DateString {
  if (value === null) return fallback;
  try {
    dateToDayNumber(value);
    return value;
  } catch {
    return fallback;
  }
}

/** 從網址參數還原條件。不合法的值退回預設。文字搜尋不放網址（內文不進網址）。 */
export function filtersFromParams(params: URLSearchParams, today: DateString): Filters {
  const defaults = defaultFilters(today);
  return {
    from: validDateOr(params.get('from'), defaults.from),
    to: validDateOr(params.get('to'), defaults.to),
    user_ids: params.getAll('u'),
    categories: params.getAll('c'),
    tags: params.getAll('t'),
    text: '',
    show_deleted: params.get('del') === '1',
  };
}

/** 寫入網址參數，與預設相同的欄位省略。不含文字搜尋。 */
export function filtersToParams(filters: Filters, today: DateString): URLSearchParams {
  const defaults = defaultFilters(today);
  const params = new URLSearchParams();
  if (filters.from !== defaults.from) params.set('from', filters.from);
  if (filters.to !== defaults.to) params.set('to', filters.to);
  for (const id of filters.user_ids) params.append('u', id);
  for (const name of filters.categories) params.append('c', name);
  for (const name of filters.tags) params.append('t', name);
  if (filters.show_deleted) params.set('del', '1');
  return params;
}

export function isDefaultFilters(filters: Filters, today: DateString): boolean {
  const defaults = defaultFilters(today);
  return (
    filters.from === defaults.from &&
    filters.to === defaults.to &&
    filters.user_ids.length === 0 &&
    filters.categories.length === 0 &&
    filters.tags.length === 0 &&
    filters.text === '' &&
    !filters.show_deleted
  );
}

/** 範圍反過來時，以起日為準，避免送出不合理的查詢。 */
export function effectiveRange(filters: Filters): { from: DateString; to: DateString } {
  return { from: filters.from, to: filters.to < filters.from ? filters.from : filters.to };
}

export interface FilterLookups {
  categoriesById: ReadonlyMap<string, Category>;
  tagsById: ReadonlyMap<string, Tag>;
}

export function applyFilters(
  events: readonly EventRecord[],
  filters: Filters,
  lookups: FilterLookups,
): EventRecord[] {
  const wantedCategories = new Set(filters.categories.map((name) => name.toLowerCase()));
  const wantedTags = new Set(filters.tags.map((name) => name.toLowerCase()));
  const needle = filters.text.trim().toLowerCase();

  return events.filter((event) => {
    if (filters.user_ids.length > 0 && !filters.user_ids.includes(event.user_id)) return false;

    if (wantedCategories.size > 0) {
      const label = categoryLabel(event, lookups.categoriesById);
      if (label === null || !wantedCategories.has(label.toLowerCase())) return false;
    }

    if (wantedTags.size > 0) {
      const hasTag = event.tag_ids.some((id) => {
        const tag = lookups.tagsById.get(id);
        return tag !== undefined && wantedTags.has(tag.name.toLowerCase());
      });
      if (!hasTag) return false;
    }

    if (needle !== '') {
      const haystack = `${event.title}\n${event.what}\n${event.result}\n${event.motivation}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

/** 類別選項：啟用中的固定類別，加上事件裡出現過的類別（固定或自行輸入），名稱合併。 */
export function categoryOptions(
  categories: readonly Category[],
  events: readonly EventRecord[],
  categoriesById: ReadonlyMap<string, Category>,
): string[] {
  const byLower = new Map<string, string>();
  const add = (name: string | null) => {
    if (name !== null && !byLower.has(name.toLowerCase())) byLower.set(name.toLowerCase(), name);
  };
  [...categories].sort((a, b) => a.sort_order - b.sort_order).forEach((c) => c.is_active && add(c.name));
  events.forEach((e) => add(categoryLabel(e, categoriesById)));
  return [...byLower.values()];
}

/** tag 選項：依名稱合併（不同人的同名 tag 算同一個）。 */
export function tagOptions(tags: readonly Tag[]): string[] {
  const byLower = new Map<string, string>();
  for (const tag of tags) {
    if (!byLower.has(tag.name.toLowerCase())) byLower.set(tag.name.toLowerCase(), tag.name);
  }
  return [...byLower.values()].sort((a, b) => a.localeCompare(b));
}
