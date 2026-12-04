import { describe, expect, it } from 'vitest';
import { addDays, dateToDayNumber, dayNumberToDate } from './dates';

describe('dates', () => {
  it('round-trips a date through day number', () => {
    expect(dayNumberToDate(dateToDayNumber('2026-12-04'))).toBe('2026-12-04');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('gives consecutive days consecutive numbers', () => {
    expect(dateToDayNumber('2026-12-05') - dateToDayNumber('2026-12-04')).toBe(1);
  });

  it('rejects malformed and impossible dates', () => {
    expect(() => dateToDayNumber('2026-13-01')).toThrow();
    expect(() => dateToDayNumber('2026-02-30')).toThrow();
    expect(() => dateToDayNumber('2026/12/04')).toThrow();
    expect(() => dateToDayNumber('')).toThrow();
  });
});
