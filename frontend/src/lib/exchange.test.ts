import { describe, expect, it } from 'vitest';
import {
  countDuplicates,
  exportCsv,
  exportJson,
  parseCsvImport,
  parseImportFile,
  parseJsonImport,
} from './exchange';
import type { ImportRow } from '../types';

const TODAY = '2026-12-04';

const rows: ImportRow[] = [
  { event_date: '2026-12-01', what: '含逗號, 與 "引號"', result: '第一行\n第二行', motivation: '', category: '開發', tags: ['a', 'b'] },
  { event_date: '2026-11-30', what: '無類別', result: '', motivation: '原因', category: '', tags: [] },
];

describe('export and re-import', () => {
  it('round-trips through CSV', () => {
    const result = parseCsvImport(exportCsv(rows), TODAY);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual(rows);
  });

  it('round-trips through JSON', () => {
    const result = parseJsonImport(exportJson(rows, '2026-12-04T00:00:00Z'), TODAY);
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
      { event_date: '2026-12-01', what: 'x', result: '', motivation: '', category: '開發', tags: ['t1', 't2'] },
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
    const result = parseJsonImport(JSON.stringify({ schema_version: 2, events: [] }), TODAY);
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
    expect(parseImportFile('x.JSON', exportJson(rows, ''), TODAY).rows).toEqual(rows);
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
