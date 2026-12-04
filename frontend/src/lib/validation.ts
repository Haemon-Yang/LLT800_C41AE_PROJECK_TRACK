// 事件欄位的前端檢查，只是為了先提示。最終判斷在資料庫（見 docs/dev_guidelines/07_frontend_and_supabase.md）。

import { FUTURE_DAYS_ALLOWED, LIMITS } from '../config';
import { addDays, dateToDayNumber } from './dates';
import type { DateString } from '../types';

export interface EventFields {
  event_date: string;
  what: string;
  result: string;
  motivation: string;
  /** 自行輸入的類別；沒有則為 null。 */
  category_custom: string | null;
  tag_names: readonly string[];
}

export type FieldName = 'event_date' | 'what' | 'result' | 'motivation' | 'category_custom' | 'tag_names';
export type FieldErrors = Partial<Record<FieldName, string>>;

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

  const badTag = fields.tag_names.find((name) => name.trim() === '' || name.length > LIMITS.tag_name);
  if (badTag !== undefined) errors.tag_names = `tag 不可為空，且最多 ${LIMITS.tag_name} 字`;

  return errors;
}
