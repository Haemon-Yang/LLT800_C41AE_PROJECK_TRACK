import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, parseView } from './view';

describe('parseView', () => {
  it('reads a known view from the query string', () => {
    expect(parseView('?view=timeline')).toBe('timeline');
    expect(parseView('?x=1&view=records')).toBe('records');
  });

  it('falls back to the default for missing or unknown values', () => {
    expect(parseView('')).toBe(DEFAULT_VIEW);
    expect(parseView('?view=admin')).toBe(DEFAULT_VIEW);
    expect(parseView('?view=')).toBe(DEFAULT_VIEW);
  });
});
