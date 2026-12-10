import { describe, expect, it } from 'vitest';
import {
  applyFilters,
  categoryOptions,
  defaultFilters,
  effectiveRange,
  filtersFromParams,
  filtersToParams,
  isDefaultFilters,
  tagOptions,
  type Filters,
} from './filters';
import type { Category, EventRecord, Tag } from '../types';

const TODAY = '2026-12-04';

const categories: Category[] = [
  { id: 'c1', name: '開發', color: '#0e7c86', sort_order: 1, is_active: true },
  { id: 'c2', name: '會議', color: '#3b6fd4', sort_order: 2, is_active: true },
];
const tags: Tag[] = [
  { id: 't1', project_id: 'p', name: 'Frontend' },
  { id: 't2', project_id: 'p', name: 'frontend' },
  { id: 't3', project_id: 'p', name: '報告' },
];
const lookups = {
  categoriesById: new Map(categories.map((c) => [c.id, c])),
  tagsById: new Map(tags.map((t) => [t.id, t])),
};

function ev(id: string, patch: Partial<EventRecord>): EventRecord {
  return {
    id,
    project_id: 'p1',
    user_id: 'a',
    event_date: '2026-12-01',
    title: '',
    what: 'w',
    result: '',
    motivation: '',
    category_id: null,
    category_custom: null,
    due_date: null,
    status_basic: 'done',
    status_agile: 'closed',
    links: [],
    assignee_id: null,
    assigned_date: null,
    full_control: false,
    revision: 1,
    created_at: '',
    updated_at: '',
    deleted_at: null,
    tag_ids: [],
    ...patch,
  };
}

const events = [
  ev('1', { user_id: 'a', category_id: 'c1', tag_ids: ['t1'], what: 'Fix the Login bug' }),
  ev('2', { user_id: 'b', category_custom: '開發', tag_ids: ['t2', 't3'], motivation: '客戶回報' }),
  ev('3', { user_id: 'b', category_custom: '支援客戶' }),
  ev('4', { user_id: 'a' }),
];

function filtered(patch: Partial<Filters>): string[] {
  return applyFilters(events, { ...defaultFilters(TODAY), ...patch }, lookups).map((e) => e.id);
}

describe('applyFilters', () => {
  it('returns everything for default filters', () => {
    expect(filtered({})).toEqual(['1', '2', '3', '4']);
  });

  it('filters by multiple users', () => {
    expect(filtered({ user_ids: ['b'] })).toEqual(['2', '3']);
    expect(filtered({ user_ids: ['a', 'b'] })).toEqual(['1', '2', '3', '4']);
  });

  it('merges fixed and custom categories of the same name', () => {
    expect(filtered({ categories: ['開發'] })).toEqual(['1', '2']);
    expect(filtered({ categories: ['開發', '支援客戶'] })).toEqual(['1', '2', '3']);
  });

  it('merges same-named tags of different users, ignoring case', () => {
    expect(filtered({ tags: ['frontend'] })).toEqual(['1', '2']);
    expect(filtered({ tags: ['報告'] })).toEqual(['2']);
  });

  it('searches what, result and motivation, ignoring case', () => {
    expect(filtered({ text: 'login' })).toEqual(['1']);
    expect(filtered({ text: '客戶回報' })).toEqual(['2']);
    expect(filtered({ text: 'nothing matches' })).toEqual([]);
  });

  it('combines conditions with AND', () => {
    expect(filtered({ user_ids: ['b'], categories: ['開發'] })).toEqual(['2']);
  });
});

describe('url params', () => {
  it('omits defaults and never writes the search text', () => {
    const f = { ...defaultFilters(TODAY), text: 'secret', user_ids: ['a'], tags: ['x'], show_deleted: true };
    const query = filtersToParams(f, TODAY).toString();
    expect(query).not.toContain('secret');
    expect(query).toBe('u=a&t=x&del=1');
  });

  it('round-trips and falls back to defaults on bad dates', () => {
    const f = { ...defaultFilters(TODAY), from: '2026-10-01', categories: ['開發', 'a b'] };
    expect(filtersFromParams(filtersToParams(f, TODAY), TODAY)).toEqual(f);
    const bad = filtersFromParams(new URLSearchParams('from=nope&to=2026-13-40'), TODAY);
    expect(bad.from).toBe(defaultFilters(TODAY).from);
    expect(bad.to).toBe(TODAY);
  });

  it('detects default filters', () => {
    expect(isDefaultFilters(defaultFilters(TODAY), TODAY)).toBe(true);
    expect(isDefaultFilters({ ...defaultFilters(TODAY), text: 'x' }, TODAY)).toBe(false);
  });
});

describe('effectiveRange and options', () => {
  it('fixes a reversed range to the start date', () => {
    expect(effectiveRange({ ...defaultFilters(TODAY), from: '2026-12-01', to: '2026-11-01' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
    });
  });

  it('lists categories merged by name and tags merged by name', () => {
    expect(categoryOptions(categories, events, lookups.categoriesById)).toEqual(['開發', '會議', '支援客戶']);
    // 排序依系統語系，所以只比較內容。
    expect([...tagOptions(tags)].sort()).toEqual(['Frontend', '報告'].sort());
  });
});
