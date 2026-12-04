import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './csv';

describe('parseCsv', () => {
  it('parses plain rows with CRLF and LF', () => {
    expect(parseCsv('a,b\r\nc,d\ne,f')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  });

  it('strips a leading BOM', () => {
    expect(parseCsv('﻿a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('handles quoted commas, quotes and newlines', () => {
    expect(parseCsv('"a,1","he said ""hi""","line1\nline2"')).toEqual([['a,1', 'he said "hi"', 'line1\nline2']]);
  });

  it('keeps empty fields', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([['a', '', 'c'], ['', '', '']]);
  });

  it('throws on an unterminated quote', () => {
    expect(() => parseCsv('"abc')).toThrow();
  });

  it('returns no rows for empty text', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

describe('toCsv', () => {
  it('quotes only fields that need it and round-trips through parseCsv', () => {
    const rows = [['x', 'a,b', 'q"q', 'l1\nl2', '']];
    const text = toCsv(rows);
    expect(text).toBe('x,"a,b","q""q","l1\nl2",');
    expect(parseCsv(text)).toEqual(rows);
  });
});
