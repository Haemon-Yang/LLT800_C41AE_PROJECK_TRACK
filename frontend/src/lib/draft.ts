// 表單與表格內編輯共用的草稿：畫面上的文字欄位 <-> API 的 EventInput。純函式。

import type { Category, DateString, EventInput, EventRecord, Tag } from '../types';

export interface EventDraft {
  event_date: DateString;
  what: string;
  result: string;
  motivation: string;
  /** 類別欄的文字：固定類別的名稱或自行輸入的文字；空字串代表未分類。 */
  category_text: string;
  /** tag 欄的文字，以逗號分隔。 */
  tags_text: string;
}

export function emptyDraft(date: DateString): EventDraft {
  return { event_date: date, what: '', result: '', motivation: '', category_text: '', tags_text: '' };
}

/** 事件的類別顯示名稱：固定類別名稱、自行輸入的文字，或 null（未分類）。 */
export function categoryLabel(
  event: Pick<EventRecord, 'category_id' | 'category_custom'>,
  categoriesById: ReadonlyMap<string, Category>,
): string | null {
  if (event.category_id !== null) return categoriesById.get(event.category_id)?.name ?? null;
  return event.category_custom;
}

export function eventToDraft(
  event: EventRecord,
  categoriesById: ReadonlyMap<string, Category>,
  tagsById: ReadonlyMap<string, Tag>,
): EventDraft {
  const names = event.tag_ids.flatMap((id) => {
    const tag = tagsById.get(id);
    return tag ? [tag.name] : [];
  });
  return {
    event_date: event.event_date,
    what: event.what,
    result: event.result,
    motivation: event.motivation,
    category_text: categoryLabel(event, categoriesById) ?? '',
    tags_text: names.join(', '),
  };
}

/** 以逗號（半形、全形）分隔，去掉前後空白與空項，名稱相同（不分大小寫）只留第一個。 */
export function parseTagsText(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of text.split(/[,，]/)) {
    const name = part.trim();
    const key = name.toLowerCase();
    if (name !== '' && !seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  return result;
}

/**
 * 類別欄文字決定是固定類別還是自行輸入。
 * 與啟用中的固定類別同名（不分大小寫）就用固定類別；否則是自行輸入。
 * keepCategoryId：編輯時若文字沒變，保留原本的類別（即使它已停用），避免悄悄改成自行輸入。
 */
export function resolveCategory(
  text: string,
  categories: readonly Category[],
  keepCategoryId: string | null = null,
): Pick<EventInput, 'category_id' | 'category_custom'> {
  const trimmed = text.trim();
  if (trimmed === '') return { category_id: null, category_custom: null };
  const lower = trimmed.toLowerCase();
  const kept = keepCategoryId === null ? undefined : categories.find((c) => c.id === keepCategoryId);
  if (kept && kept.name.toLowerCase() === lower) return { category_id: kept.id, category_custom: null };
  const fixed = categories.find((c) => c.is_active && c.name.toLowerCase() === lower);
  if (fixed) return { category_id: fixed.id, category_custom: null };
  return { category_id: null, category_custom: trimmed };
}

export function draftToInput(
  draft: EventDraft,
  categories: readonly Category[],
  keepCategoryId: string | null = null,
): EventInput {
  return {
    event_date: draft.event_date,
    what: draft.what,
    result: draft.result,
    motivation: draft.motivation,
    ...resolveCategory(draft.category_text, categories, keepCategoryId),
    tag_names: parseTagsText(draft.tags_text),
  };
}
