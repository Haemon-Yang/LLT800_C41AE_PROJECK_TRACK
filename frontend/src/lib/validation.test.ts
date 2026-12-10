import { describe, expect, it } from 'vitest';
import { LIMITS } from '../config';
import { validateEventFields, type EventFields } from './validation';

const TODAY = '2026-12-04';
const valid: EventFields = {
  event_date: '2026-12-01',
  what: '做事',
  result: '',
  motivation: '',
  category_custom: null,
  tag_names: [],
};

describe('validateEventFields', () => {
  it('accepts a valid event', () => {
    expect(validateEventFields(valid, TODAY)).toEqual({});
  });

  it('accepts an empty title and up to 100 characters, rejects longer', () => {
    expect(validateEventFields({ ...valid, title: '' }, TODAY)).toEqual({});
    expect(validateEventFields({ ...valid, title: 'a'.repeat(LIMITS.title) }, TODAY)).toEqual({});
    expect(validateEventFields({ ...valid, title: 'a'.repeat(LIMITS.title + 1) }, TODAY).title).toBeDefined();
  });

  it('accepts today but rejects a future date', () => {
    expect(validateEventFields({ ...valid, event_date: TODAY }, TODAY)).toEqual({});
    expect(validateEventFields({ ...valid, event_date: '2026-12-05' }, TODAY).event_date).toBeDefined();
  });

  it('rejects malformed or impossible dates', () => {
    expect(validateEventFields({ ...valid, event_date: '2026-02-30' }, TODAY).event_date).toBeDefined();
    expect(validateEventFields({ ...valid, event_date: '' }, TODAY).event_date).toBeDefined();
  });

  it('requires what, and enforces length limits', () => {
    expect(validateEventFields({ ...valid, what: '   ' }, TODAY).what).toBeDefined();
    expect(validateEventFields({ ...valid, what: 'x'.repeat(LIMITS.what) }, TODAY).what).toBeUndefined();
    expect(validateEventFields({ ...valid, what: 'x'.repeat(LIMITS.what + 1) }, TODAY).what).toBeDefined();
    expect(validateEventFields({ ...valid, result: 'x'.repeat(LIMITS.result + 1) }, TODAY).result).toBeDefined();
    expect(validateEventFields({ ...valid, motivation: 'x'.repeat(LIMITS.motivation + 1) }, TODAY).motivation).toBeDefined();
  });

  it('rejects blank or too long custom categories and bad tags', () => {
    expect(validateEventFields({ ...valid, category_custom: '  ' }, TODAY).category_custom).toBeDefined();
    expect(
      validateEventFields({ ...valid, category_custom: 'x'.repeat(LIMITS.category_custom + 1) }, TODAY).category_custom,
    ).toBeDefined();
    expect(validateEventFields({ ...valid, tag_names: ['ok', ' '] }, TODAY).tag_names).toBeDefined();
    expect(validateEventFields({ ...valid, tag_names: ['x'.repeat(LIMITS.tag_name + 1)] }, TODAY).tag_names).toBeDefined();
  });
});
