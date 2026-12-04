// 匯入匯出：格式見 docs/data_model.md。解析、驗證、重複判斷都是純函式，匯入前的預覽用它們。
// 前端的驗證只為預覽，資料庫是最終判斷。

import { SCHEMA_VERSION } from '../config';
import { parseCsv, toCsv } from './csv';
import { categoryLabel } from './draft';
import { validateEventFields } from './validation';
import type { Category, DateString, EventRecord, ImportRow, RowError, Tag } from '../types';

export const IMPORT_FIELDS = ['event_date', 'what', 'result', 'motivation', 'category', 'tags'] as const;
const TAG_SEPARATOR = '|';

export interface ParseResult {
  rows: ImportRow[];
  errors: RowError[];
}

/** 有任何錯誤時 rows 一定是空的：整批拒絕，不是略過有問題的列。 */
function rejected(errors: RowError[]): ParseResult {
  return { rows: [], errors };
}

/** 同一使用者的重複判斷鍵：日期、三個文字欄位與類別（不分大小寫）完全相同。 */
export function duplicateKey(row: ImportRow): string {
  return [row.event_date, row.what, row.result, row.motivation, row.category.trim().toLowerCase()].join('\u0000');
}

export function eventsToImportRows(
  events: readonly EventRecord[],
  categoriesById: ReadonlyMap<string, Category>,
  tagsById: ReadonlyMap<string, Tag>,
): ImportRow[] {
  return events.map((event) => ({
    event_date: event.event_date,
    what: event.what,
    result: event.result,
    motivation: event.motivation,
    category: categoryLabel(event, categoriesById) ?? '',
    tags: event.tag_ids.flatMap((id) => {
      const tag = tagsById.get(id);
      return tag ? [tag.name] : [];
    }),
  }));
}

export function exportJson(rows: readonly ImportRow[], exportedAt: string): string {
  return JSON.stringify({ schema_version: SCHEMA_VERSION, exported_at: exportedAt, events: rows }, null, 2);
}

/** 開頭加 BOM，Excel 才會用 UTF-8 開啟；匯入時 BOM 會被去掉。 */
export function exportCsv(rows: readonly ImportRow[]): string {
  const body = rows.map((r) => [r.event_date, r.what, r.result, r.motivation, r.category, r.tags.join(TAG_SEPARATOR)]);
  return `﻿${toCsv([[...IMPORT_FIELDS], ...body])}`;
}

/** 逐列檢查欄位內容，回傳錯誤訊息。 */
function checkRow(row: ImportRow, today: DateString): string[] {
  const errors = validateEventFields(
    {
      event_date: row.event_date,
      what: row.what,
      result: row.result,
      motivation: row.motivation,
      category_custom: row.category === '' ? null : row.category,
      tag_names: row.tags,
    },
    today,
  );
  return Object.entries(errors).map(([field, message]) => `${field}：${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 讀文字欄位：缺少或 null 視為空字串，其他型別視為錯誤。 */
function readText(source: Record<string, unknown>, key: string, errors: string[]): string {
  const value = source[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    errors.push(`${key} 必須是文字`);
    return '';
  }
  return value;
}

export function parseJsonImport(text: string, today: DateString): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return rejected([{ row: 0, message: '不是有效的 JSON' }]);
  }
  if (!isRecord(data)) return rejected([{ row: 0, message: '最外層必須是物件' }]);
  if (data.schema_version !== SCHEMA_VERSION) {
    return rejected([{ row: 0, message: `schema_version 不認得（只支援 ${SCHEMA_VERSION}）` }]);
  }
  if (!Array.isArray(data.events)) return rejected([{ row: 0, message: '缺少 events 陣列' }]);

  const rows: ImportRow[] = [];
  const errors: RowError[] = [];
  data.events.forEach((item: unknown, index: number) => {
    const row = index + 1;
    if (!isRecord(item)) {
      errors.push({ row, message: '必須是物件' });
      return;
    }
    const unknownKeys = Object.keys(item).filter((key) => !(IMPORT_FIELDS as readonly string[]).includes(key));
    if (unknownKeys.length > 0) {
      errors.push({ row, message: `不可包含欄位：${unknownKeys.join('、')}` });
      return;
    }
    const problems: string[] = [];
    const tagsValue = item.tags;
    let tags: string[] = [];
    if (tagsValue !== undefined && tagsValue !== null) {
      if (Array.isArray(tagsValue) && tagsValue.every((t): t is string => typeof t === 'string')) tags = tagsValue;
      else problems.push('tags 必須是文字陣列');
    }
    const parsed: ImportRow = {
      event_date: readText(item, 'event_date', problems),
      what: readText(item, 'what', problems),
      result: readText(item, 'result', problems),
      motivation: readText(item, 'motivation', problems),
      category: readText(item, 'category', problems),
      tags,
    };
    problems.push(...checkRow(parsed, today));
    problems.forEach((message) => errors.push({ row, message }));
    rows.push(parsed);
  });
  return errors.length > 0 ? rejected(errors) : { rows, errors: [] };
}

export function parseCsvImport(text: string, today: DateString): ParseResult {
  let records: string[][];
  try {
    records = parseCsv(text);
  } catch (error) {
    return rejected([{ row: 0, message: error instanceof Error ? error.message : 'CSV 格式錯誤' }]);
  }
  const header = records[0];
  if (header === undefined) return rejected([{ row: 0, message: '檔案是空的' }]);
  if (header.map((h) => h.trim()).join(',') !== IMPORT_FIELDS.join(',')) {
    return rejected([{ row: 1, message: `標頭必須是：${IMPORT_FIELDS.join(',')}` }]);
  }

  const rows: ImportRow[] = [];
  const errors: RowError[] = [];
  records.slice(1).forEach((record, index) => {
    if (record.length === 1 && record[0] === '') return; // 空白行
    const row = index + 2; // 標頭是第 1 列
    if (record.length !== IMPORT_FIELDS.length) {
      errors.push({ row, message: `需要 ${IMPORT_FIELDS.length} 欄，實際 ${record.length} 欄` });
      return;
    }
    const [event_date = '', what = '', result = '', motivation = '', category = '', tagsText = ''] = record;
    const parsed: ImportRow = {
      event_date,
      what,
      result,
      motivation,
      category,
      tags: tagsText === '' ? [] : tagsText.split(TAG_SEPARATOR),
    };
    checkRow(parsed, today).forEach((message) => errors.push({ row, message }));
    rows.push(parsed);
  });
  return errors.length > 0 ? rejected(errors) : { rows, errors: [] };
}

/** 依副檔名決定格式。 */
export function parseImportFile(filename: string, text: string, today: DateString): ParseResult {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return parseJsonImport(text, today);
  if (lower.endsWith('.csv')) return parseCsvImport(text, today);
  return rejected([{ row: 0, message: '只支援 .csv 與 .json 檔案' }]);
}

/** 預覽用：檔案內重複或與已載入的自己事件重複的列數。 */
export function countDuplicates(rows: readonly ImportRow[], existing: readonly ImportRow[]): number {
  const seen = new Set(existing.map(duplicateKey));
  let duplicates = 0;
  for (const row of rows) {
    const key = duplicateKey(row);
    if (seen.has(key)) duplicates += 1;
    else seen.add(key);
  }
  return duplicates;
}
