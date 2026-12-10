// 匯入匯出：格式見 docs/data_model.md。解析、驗證、重複判斷都是純函式，匯入前的預覽用它們。
// 前端的驗證只為預覽，資料庫是最終判斷。

import { SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from '../config';
import { parseCsv, toCsv } from './csv';
import { categoryLabel, linksToText, parseLinksText } from './draft';
import { validateEventFields } from './validation';
import type { AgileStatus, BasicStatus, Category, DateString, EventLink, EventRecord, ExportRow, ImportRow, RowError, Tag } from '../types';

/** 版本 1、2、3 的欄位（沒有 title）。舊檔照舊可匯入，所以仍認得這三種標頭。 */
const V1_FIELDS = ['event_date', 'what', 'result', 'motivation', 'category', 'tags'] as const;
const V2_FIELDS = [...V1_FIELDS, 'due_date', 'status_basic', 'status_agile', 'links'] as const;
const V3_FIELDS = [...V2_FIELDS, 'owner', 'assignee'] as const;
/** 版本 4 的欄位：多了 title（排在 event_date 後面）。 */
export const IMPORT_FIELDS = [
  'event_date',
  'title',
  'what',
  'result',
  'motivation',
  'category',
  'tags',
  'due_date',
  'status_basic',
  'status_agile',
  'links',
] as const;
/** 版本 3 匯出多的兩欄：只供閱讀，匯入時忽略。 */
export const EXPORT_ONLY_FIELDS = ['owner', 'assignee'] as const;
export const EXPORT_FIELDS = [...IMPORT_FIELDS, ...EXPORT_ONLY_FIELDS] as const;
const LEGACY_FIELDS = V1_FIELDS;
const BASIC_VALUES: readonly string[] = ['todo', 'doing', 'done'];
const AGILE_VALUES: readonly string[] = ['new', 'active', 'resolved', 'closed'];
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
    title: event.title,
    what: event.what,
    result: event.result,
    motivation: event.motivation,
    category: categoryLabel(event, categoriesById) ?? '',
    tags: event.tag_ids.flatMap((id) => {
      const tag = tagsById.get(id);
      return tag ? [tag.name] : [];
    }),
    due_date: event.due_date ?? '',
    status_basic: event.status_basic,
    status_agile: event.status_agile,
    links: event.links.map((l) => ({ url: l.url, title: l.title })),
  }));
}

export function eventsToExportRows(
  events: readonly EventRecord[],
  categoriesById: ReadonlyMap<string, Category>,
  tagsById: ReadonlyMap<string, Tag>,
  usersById: ReadonlyMap<string, { display_name: string }>,
): ExportRow[] {
  const nameOf = (id: string | null): string => (id === null ? '' : (usersById.get(id)?.display_name ?? '未知使用者'));
  return eventsToImportRows(events, categoriesById, tagsById).map((row, index) => {
    const event = events[index];
    return { ...row, owner: nameOf(event?.user_id ?? null), assignee: nameOf(event?.assignee_id ?? null) };
  });
}

export function exportJson(rows: readonly ExportRow[], exportedAt: string): string {
  return JSON.stringify({ schema_version: SCHEMA_VERSION, exported_at: exportedAt, events: rows }, null, 2);
}

/** 開頭加 BOM，Excel 才會用 UTF-8 開啟；匯入時 BOM 會被去掉。 */
export function exportCsv(rows: readonly ExportRow[]): string {
  // 連結一行一個「標題 | 網址」（與表單相同），放在引號包起來的儲存格內。
  const body = rows.map((r) => [
    r.event_date,
    r.title,
    r.what,
    r.result,
    r.motivation,
    r.category,
    r.tags.join(TAG_SEPARATOR),
    r.due_date,
    r.status_basic,
    r.status_agile,
    linksToText(r.links),
    r.owner,
    r.assignee,
  ]);
  return `﻿${toCsv([[...EXPORT_FIELDS], ...body])}`;
}

/** 逐列檢查欄位內容，回傳錯誤訊息。 */
function checkRow(row: ImportRow, today: DateString): string[] {
  const errors = validateEventFields(
    {
      event_date: row.event_date,
      title: row.title,
      what: row.what,
      result: row.result,
      motivation: row.motivation,
      category_custom: row.category === '' ? null : row.category,
      tag_names: row.tags,
      due_date: row.due_date,
      status_basic: row.status_basic,
      status_agile: row.status_agile,
      links: row.links,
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

/** 讀狀態欄位：缺少或空字串用預設，不在清單內視為錯誤。 */
function readStatus(source: Record<string, unknown>, key: string, allowed: readonly string[], fallback: string, errors: string[]): string {
  const value = readText(source, key, errors);
  if (value === '') return fallback;
  if (!allowed.includes(value)) {
    errors.push(`${key} 必須是 ${allowed.join('、')} 其中之一`);
    return fallback;
  }
  return value;
}

function readLinks(value: unknown, errors: string[]): EventLink[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push('links 必須是陣列');
    return [];
  }
  const links: EventLink[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.url !== 'string' || (item.title !== undefined && typeof item.title !== 'string')) {
      errors.push('links 的每一項需為 {url, title}');
      return [];
    }
    links.push({ url: item.url, title: item.title ?? '' });
  }
  return links;
}

/** 把 JSON.parse 的錯誤換成使用者看得懂的位置與常見原因。 */
function jsonSyntaxMessage(text: string, error: unknown): string {
  const raw = error instanceof Error ? error.message : '';
  const lineColumn = /line (\d+) column (\d+)/.exec(raw);
  const position = /position (\d+)/.exec(raw);
  let line: number | null = null;
  if (lineColumn) line = Number(lineColumn[1]);
  else if (position) line = text.slice(0, Number(position[1])).split('\n').length;
  const where = line === null ? '' : `第 ${line} 行附近：`;
  return `${where}JSON 語法錯誤（常見原因：最後一項後面多了逗號，或少了引號、括號）`;
}

export function parseJsonImport(text: string, today: DateString): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return rejected([{ row: 0, message: jsonSyntaxMessage(text, error) }]);
  }
  if (!isRecord(data)) return rejected([{ row: 0, message: '最外層必須是物件' }]);
  if (typeof data.schema_version !== 'number' || !SUPPORTED_SCHEMA_VERSIONS.includes(data.schema_version)) {
    return rejected([{ row: 0, message: `schema_version 不認得（只支援 ${SUPPORTED_SCHEMA_VERSIONS.join('、')}）` }]);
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
    const unknownKeys = Object.keys(item).filter((key) => !(EXPORT_FIELDS as readonly string[]).includes(key));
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
      title: readText(item, 'title', problems),
      what: readText(item, 'what', problems),
      result: readText(item, 'result', problems),
      motivation: readText(item, 'motivation', problems),
      category: readText(item, 'category', problems),
      tags,
      due_date: readText(item, 'due_date', problems),
      status_basic: readStatus(item, 'status_basic', BASIC_VALUES, 'done', problems) as BasicStatus,
      status_agile: readStatus(item, 'status_agile', AGILE_VALUES, 'closed', problems) as AgileStatus,
      links: readLinks(item.links, problems),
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
  const names = header.map((h) => h.trim());
  const headerText = names.join(',');
  const layouts: readonly (readonly string[])[] = [V1_FIELDS, V2_FIELDS, V3_FIELDS, IMPORT_FIELDS, EXPORT_FIELDS];
  const layout = layouts.find((fields) => fields.join(',') === headerText);
  if (!layout) return rejected([{ row: 1, message: describeBadHeader(names) }]);
  const columns = layout.length;

  const rows: ImportRow[] = [];
  const errors: RowError[] = [];
  records.slice(1).forEach((record, index) => {
    if (record.length === 1 && record[0] === '') return; // 空白行
    const row = index + 2; // 標頭是第 1 列
    if (record.length !== columns) {
      errors.push({ row, message: `需要 ${columns} 欄，實際 ${record.length} 欄` });
      return;
    }
    // 依標頭對應欄位：舊版沒有的欄位（title、期限、狀態、連結）用空值。
    const cell = (field: string): string => {
      const at = layout.indexOf(field);
      return at === -1 ? '' : (record[at] ?? '');
    };
    const event_date = cell('event_date');
    const title = cell('title');
    const what = cell('what');
    const result = cell('result');
    const motivation = cell('motivation');
    const category = cell('category');
    const tagsText = cell('tags');
    const due = cell('due_date');
    const basic = cell('status_basic');
    const agile = cell('status_agile');
    const linksText = cell('links');
    const problems: string[] = [];
    const status_basic = basic === '' ? 'done' : basic;
    const status_agile = agile === '' ? 'closed' : agile;
    if (!BASIC_VALUES.includes(status_basic)) problems.push(`status_basic 必須是 ${BASIC_VALUES.join('、')} 其中之一`);
    if (!AGILE_VALUES.includes(status_agile)) problems.push(`status_agile 必須是 ${AGILE_VALUES.join('、')} 其中之一`);
    const parsed: ImportRow = {
      event_date,
      title,
      what,
      result,
      motivation,
      category,
      tags: tagsText === '' ? [] : tagsText.split(TAG_SEPARATOR),
      due_date: due,
      status_basic: status_basic as BasicStatus,
      status_agile: status_agile as AgileStatus,
      links: parseLinksText(linksText),
    };
    problems.push(...checkRow(parsed, today));
    problems.forEach((message) => errors.push({ row, message }));
    rows.push(parsed);
  });
  return errors.length > 0 ? rejected(errors) : { rows, errors: [] };
}

/** 標頭不對時，說出實際哪裡不對，而不是整串貼出正確標頭。 */
function describeBadHeader(names: readonly string[]): string {
  const known = EXPORT_FIELDS as readonly string[];
  const duplicated = names.filter((n, i) => names.indexOf(n) !== i);
  const unknown = names.filter((n) => !known.includes(n));
  const missing = LEGACY_FIELDS.filter((f) => !names.includes(f));
  const problems: string[] = [];
  if (duplicated.length > 0) problems.push(`標頭有重複的欄位：${[...new Set(duplicated)].join('、')}`);
  if (unknown.length > 0) problems.push(`標頭有不認得的欄位：${unknown.map((n) => n || '（空白）').join('、')}`);
  if (missing.length > 0) problems.push(`標頭缺少欄位：${missing.join('、')}`);
  if (problems.length === 0) problems.push('標頭欄位的順序不對');
  return `${problems.join('；')}。請以匯出的 CSV 當範本`;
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
