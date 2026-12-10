// 事件欄位的前端檢查，只是為了先提示。最終判斷在資料庫（見 docs/dev_guidelines/07_frontend_and_supabase.md）。

import { FUTURE_DAYS_ALLOWED, LIMITS, LINK_LIMITS } from '../config';
import { addDays, dateToDayNumber } from './dates';
import type { AgileStatus, BasicStatus, DateString, EventLink } from '../types';

export interface EventFields {
  event_date: string;
  /** 沒給就不檢查（舊呼叫端）。 */
  title?: string;
  what: string;
  result: string;
  motivation: string;
  /** 自行輸入的類別；沒有則為 null。 */
  category_custom: string | null;
  tag_names: readonly string[];
  /** 以下為工作項目欄位；沒給就不檢查（舊呼叫端）。due_date 空字串或 null 代表沒有期限。 */
  due_date?: string | null;
  status_basic?: string;
  status_agile?: string;
  links?: readonly EventLink[];
}

export type FieldName = 'event_date' | 'title' | 'what' | 'result' | 'motivation' | 'category_custom' | 'tag_names' | 'due_date' | 'status_basic' | 'status_agile' | 'links';
export type FieldErrors = Partial<Record<FieldName, string>>;

const BASIC_VALUES: readonly BasicStatus[] = ['todo', 'doing', 'done'];
const AGILE_VALUES: readonly AgileStatus[] = ['new', 'active', 'resolved', 'closed'];

/** 只接受 http(s)，且不含空白（與資料庫規則一致）。 */
export function isSafeUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/.test(value);
}

function isValidDate(value: string): boolean {
  try {
    dateToDayNumber(value);
    return true;
  } catch {
    return false;
  }
}

/** 回傳每個有問題的欄位與原因；沒有問題時是空物件。 */
export function validateEventFields(fields: EventFields, today: DateString): FieldErrors {
  const errors: FieldErrors = {};

  if (!isValidDate(fields.event_date)) {
    errors.event_date = '日期格式需為 YYYY-MM-DD 且是存在的日期';
  } else if (fields.event_date > addDays(today, FUTURE_DAYS_ALLOWED)) {
    errors.event_date = '日期不可晚於今天';
  }

  if ((fields.title ?? '').length > LIMITS.title) errors.title = `「標題」最多 ${LIMITS.title} 字`;

  if (fields.what.trim() === '') errors.what = '「做了什麼」為必填';
  else if (fields.what.length > LIMITS.what) errors.what = `「做了什麼」最多 ${LIMITS.what} 字`;

  if (fields.result.length > LIMITS.result) errors.result = `「成果」最多 ${LIMITS.result} 字`;
  if (fields.motivation.length > LIMITS.motivation) errors.motivation = `「動機」最多 ${LIMITS.motivation} 字`;

  if (fields.category_custom !== null) {
    if (fields.category_custom.trim() === '') errors.category_custom = '類別不可只有空白';
    else if (fields.category_custom.length > LIMITS.category_custom) {
      errors.category_custom = `類別最多 ${LIMITS.category_custom} 字`;
    }
  }

  const due = fields.due_date ?? '';
  if (due !== '') {
    if (!isValidDate(due)) errors.due_date = '期限格式需為 YYYY-MM-DD 且是存在的日期';
    else if (isValidDate(fields.event_date) && due < fields.event_date) errors.due_date = '期限不可早於開始日';
  }
  if (fields.status_basic !== undefined && !BASIC_VALUES.includes(fields.status_basic as BasicStatus)) {
    errors.status_basic = 'Basic 狀態不正確';
  }
  if (fields.status_agile !== undefined && !AGILE_VALUES.includes(fields.status_agile as AgileStatus)) {
    errors.status_agile = 'Agile 狀態不正確';
  }
  const links = fields.links ?? [];
  if (links.length > LINK_LIMITS.max_count) errors.links = `連結最多 ${LINK_LIMITS.max_count} 個`;
  else {
    const bad = links.find((l) => !isSafeUrl(l.url) || l.url.length > LINK_LIMITS.url || l.title.length > LINK_LIMITS.title);
    if (bad !== undefined) {
      errors.links = `連結需以 http:// 或 https:// 開頭、不含空白，網址最多 ${LINK_LIMITS.url} 字、標題最多 ${LINK_LIMITS.title} 字`;
    }
  }

  const badTag = fields.tag_names.find((name) => name.trim() === '' || name.length > LIMITS.tag_name);
  if (badTag !== undefined) errors.tag_names = `tag 不可為空，且最多 ${LIMITS.tag_name} 字`;

  return errors;
}
