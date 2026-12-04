// 純日期運算。全程用 UTC 的「天數」整數，不依賴本地時區。
// 不可用 new Date("YYYY-MM-DD") 當本地日期（會被當 UTC 午夜）。

import type { DateString } from '../types';

const MS_PER_DAY = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 把 YYYY-MM-DD 轉成自 1970-01-01 起算的天數。格式或日期不合法時丟出錯誤。 */
export function dateToDayNumber(date: DateString): number {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`Invalid date: ${date}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Invalid date: ${date}`);
  }
  return ms / MS_PER_DAY;
}

/** 天數轉回 YYYY-MM-DD。 */
export function dayNumberToDate(dayNumber: number): DateString {
  const d = new Date(dayNumber * MS_PER_DAY);
  const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addDays(date: DateString, days: number): DateString {
  return dayNumberToDate(dateToDayNumber(date) + days);
}

/** 使用者本地的今天（年月日取自本地時間，不經 UTC 轉換）。 */
export function todayLocal(): DateString {
  const now = new Date();
  const yyyy = String(now.getFullYear()).padStart(4, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
