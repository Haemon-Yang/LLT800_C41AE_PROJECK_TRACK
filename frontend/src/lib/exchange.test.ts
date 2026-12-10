import { describe, expect, it } from 'vitest';
import {
  countDuplicates,
  exportCsv,
  exportJson,
  parseCsvImport,
  parseImportFile,
  parseJsonImport,
} from './exchange';
import type { ExportRow, ImportRow } from '../types';

const TODAY = '2026-12-04';

const rows: ImportRow[] = [
  { event_date: '2026-12-01', title: '第一筆', what: '含逗號, 與 "引號"', result: '第一行\n第二行', motivation: '', category: '開發', tags: ['a', 'b'], due_date: '2026-12-20', status_basic: 'doing', status_agile: 'active', links: [{ url: 'https://example.com/a', title: '設計稿' }, { url: 'https://example.com/b', title: '' }] },
  { event_date: '2026-11-30', title: '', what: '無類別', result: '', motivation: '原因', category: '', tags: [], due_date: '', status_basic: 'done', status_agile: 'closed', links: [] },
];

const exportRows: ExportRow[] = rows.map((r, i) => ({ ...r, owner: i === 0 ? 'bot1' : 'Haemon', assignee: i === 0 ? 'bot2' : '' }));

describe('export and re-import', () => {
  it('round-trips through CSV', () => {
    const result = parseCsvImport(exportCsv(exportRows), TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual(rows);
  });

  it('round-trips through JSON', () => {
    const result = parseJsonImport(exportJson(exportRows, '2026-12-04T00:00:00Z'), TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual(rows);
  });
});

describe('parseCsvImport', () => {
  const header = 'event_date,what,result,motivation,category,tags';

  it('rejects a wrong header', () => {
    const result = parseCsvImport('date,what\n2026-12-01,x', TODAY);
    expect(result.rows).toEqual([]);
    expect(result.errors[0]).toMatchObject({ row: 1 });
  });

  it('rejects the whole batch and reports row numbers and reasons', () => {
    const text = `${header}\n2026-12-01,ok,,,,\n2026-13-01,bad date,,,,\n2026-12-02,,,,,\n2026-12-03,two,cols`;
    const result = parseCsvImport(text, TODAY);
    expect(result.rows).toEqual([]);
    expect(result.errors.map((e) => e.row)).toEqual([3, 4, 5]);
    expect(result.errors[0]?.message).toContain('event_date');
    expect(result.errors[1]?.message).toContain('what');
  });

  it('reads a file with BOM and CRLF, ignoring trailing blank lines', () => {
    const text = `﻿${header}\r\n2026-12-01,x,,,開發,t1|t2\r\n\r\n`;
    const result = parseCsvImport(text, TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      { event_date: '2026-12-01', title: '', what: 'x', result: '', motivation: '', category: '開發', tags: ['t1', 't2'], due_date: '', status_basic: 'done', status_agile: 'closed', links: [] },
    ]);
  });

  it('rejects future dates and over-long text', () => {
    const text = `${header}\n2026-12-05,x,,,,\n2026-12-01,${'x'.repeat(2001)},,,,`;
    const result = parseCsvImport(text, TODAY);
    expect(result.errors.map((e) => e.row)).toEqual([2, 3]);
  });
});

describe('parseJsonImport', () => {
  it('rejects unknown schema_version without guessing', () => {
    const result = parseJsonImport(JSON.stringify({ schema_version: 5, events: [] }), TODAY);
    expect(result.rows).toEqual([]);
    expect(result.errors[0]).toMatchObject({ row: 0 });
  });

  it('rejects the whole batch when a row carries another user field', () => {
    const body = {
      schema_version: 1,
      events: [
        { event_date: '2026-12-01', what: 'ok' },
        { event_date: '2026-12-01', what: 'x', user_id: 'someone-else' },
      ],
    };
    const result = parseJsonImport(JSON.stringify(body), TODAY);
    expect(result.rows).toEqual([]);
    expect(result.errors).toEqual([{ row: 2, message: '不可包含欄位：user_id' }]);
  });

  it('rejects invalid JSON and wrong shapes', () => {
    expect(parseJsonImport('{oops', TODAY).errors[0]?.row).toBe(0);
    expect(parseJsonImport('[]', TODAY).errors[0]?.row).toBe(0);
    expect(parseJsonImport(JSON.stringify({ schema_version: 1 }), TODAY).errors[0]?.row).toBe(0);
  });

  it('reports bad field types with the row number', () => {
    const body = { schema_version: 1, events: [{ event_date: '2026-12-01', what: 5, tags: 'x' }] };
    const result = parseJsonImport(JSON.stringify(body), TODAY);
    expect(result.errors.map((e) => e.row)).toEqual([1, 1, 1]);
  });
});

describe('parseImportFile and countDuplicates', () => {
  it('chooses a parser by extension and refuses others', () => {
    expect(parseImportFile('x.txt', '', TODAY).errors[0]?.row).toBe(0);
    expect(parseImportFile('x.JSON', exportJson(exportRows, ''), TODAY).rows).toEqual(rows);
  });

  it('counts duplicates inside the file and against existing events', () => {
    const first = rows[0];
    const second = rows[1];
    if (!first || !second) throw new Error('fixture');
    const incoming = [first, { ...first, category: '開發 ' }, second];
    expect(countDuplicates(incoming, [])).toBe(1);
    expect(countDuplicates(incoming, [second])).toBe(2);
  });
});

describe('schema version 2 fields', () => {
  it('reads a version 1 JSON file and fills the defaults', () => {
    const body = { schema_version: 1, events: [{ event_date: '2026-12-01', what: 'old' }] };
    const result = parseJsonImport(JSON.stringify(body), TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ due_date: '', status_basic: 'done', status_agile: 'closed', links: [] });
  });

  it('keeps links with and without titles through CSV and JSON', () => {
    const csv = parseCsvImport(exportCsv(exportRows), TODAY);
    expect(csv.rows[0]?.links).toEqual(rows[0]?.links);
    const json = parseJsonImport(exportJson(exportRows, ''), TODAY);
    expect(json.rows[0]?.links).toEqual(rows[0]?.links);
  });

  it('allows a future due date but not one before the start date', () => {
    const base = { event_date: '2026-12-01', what: 'x' };
    const future = parseJsonImport(JSON.stringify({ schema_version: 2, events: [{ ...base, due_date: '2999-01-01' }] }), TODAY);
    expect(future.errors).toEqual([]);
    const early = parseJsonImport(JSON.stringify({ schema_version: 2, events: [{ ...base, due_date: '2026-11-30' }] }), TODAY);
    expect(early.errors.map((e) => e.message).join()).toContain('due_date');
  });

  it('rejects unknown statuses and unsafe or malformed links', () => {
    const base = { event_date: '2026-12-01', what: 'x' };
    const bad = (extra: Record<string, unknown>) =>
      parseJsonImport(JSON.stringify({ schema_version: 2, events: [{ ...base, ...extra }] }), TODAY).errors.map((e) => e.message).join();
    expect(bad({ status_basic: 'finished' })).toContain('status_basic');
    expect(bad({ status_agile: 'Done' })).toContain('status_agile');
    expect(bad({ links: [{ url: 'javascript:alert(1)' }] })).toContain('links');
    expect(bad({ links: 'https://example.com' })).toContain('links');
    expect(bad({ links: [{ url: 5 }] })).toContain('links');
  });

  it('reads the version 2 CSV header and rejects an unknown status in a cell', () => {
    const header = 'event_date,what,result,motivation,category,tags,due_date,status_basic,status_agile,links';
    expect(parseCsvImport(`${header}
2026-12-01,x,,,,,2026-12-10,doing,active,`, TODAY).errors).toEqual([]);
    const result = parseCsvImport(`${header}
2026-12-01,x,,,,,,oops,,`, TODAY);
    expect(result.errors[0]).toMatchObject({ row: 2 });
  });
});

describe('schema version 3 (owner and assignee, read only)', () => {
  it('exports who owns and who was assigned, in the last two CSV columns', () => {
    const lines = exportCsv(exportRows).replace(/^﻿/, '').split('\r\n');
    expect(lines[0]).toBe('event_date,title,what,result,motivation,category,tags,due_date,status_basic,status_agile,links,owner,assignee');
    expect(lines[1]?.endsWith(',bot1,bot2')).toBe(true);
    const json = JSON.parse(exportJson(exportRows, '')) as { schema_version: number; events: ExportRow[] };
    expect(json.schema_version).toBe(4);
    expect(json.events[0]).toMatchObject({ owner: 'bot1', assignee: 'bot2' });
  });

  it('ignores owner and assignee on import: rows never carry them', () => {
    const result = parseCsvImport(exportCsv(exportRows), TODAY);
    expect(result.rows.every((r) => !('owner' in r) && !('assignee' in r))).toBe(true);
  });
});

describe('error messages say what is actually wrong', () => {
  it('names a duplicated or unknown CSV header column', () => {
    const text = 'event_date,what,result,motivation,category,tags,what\n2026-12-01,a,b,c,,,x';
    const message = parseCsvImport(text, TODAY).errors[0]?.message ?? '';
    expect(message).toContain('重複');
    expect(message).toContain('what');
    const unknown = parseCsvImport('event_date,what,result,motivation,category,tags,foo\n', TODAY).errors[0]?.message ?? '';
    expect(unknown).toContain('不認得');
    expect(unknown).toContain('foo');
  });

  it('points at the line of a JSON syntax error', () => {
    const text = '{\n  "schema_version": 1,\n  "events": [],\n}';
    const message = parseJsonImport(text, TODAY).errors[0]?.message ?? '';
    expect(message).toContain('JSON 語法錯誤');
    expect(message).toMatch(/第 \d+ 行/);
  });
});

describe('title column', () => {
  it('still imports a version 3 CSV (no title column) with an empty title', () => {
    const text = 'event_date,what,result,motivation,category,tags,due_date,status_basic,status_agile,links,owner,assignee\n2026-12-01,舊檔,,,,,,doing,active,,bot1,';
    const result = parseCsvImport(text, TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ title: '', what: '舊檔', status_basic: 'doing', status_agile: 'active' });
  });

  it('reads the title from a version 4 CSV by header position', () => {
    const text = 'event_date,title,what,result,motivation,category,tags,due_date,status_basic,status_agile,links\n2026-12-01,標題,內容,,,,,,done,closed,';
    const result = parseCsvImport(text, TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ title: '標題', what: '內容' });
  });

  it('rejects a title longer than 100 characters', () => {
    const body = { schema_version: 4, events: [{ event_date: '2026-12-01', title: 'a'.repeat(101), what: 'x' }] };
    expect(parseJsonImport(JSON.stringify(body), TODAY).errors.map((e) => e.message).join()).toContain('title');
  });
});
