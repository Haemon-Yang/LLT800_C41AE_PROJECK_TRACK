import { describe, expect, it } from 'vitest';
import { draftToInput, emptyDraft, linksToText, parseLinksText, parseTagsText, resolveCategory } from './draft';
import type { Category } from '../types';

const categories: Category[] = [
  { id: 'c1', name: '開發', color: '#0e7c86', sort_order: 1, is_active: true },
  { id: 'c2', name: 'Meeting', color: '#3b6fd4', sort_order: 2, is_active: true },
  { id: 'c3', name: '舊類別', color: '#888888', sort_order: 3, is_active: false },
];

describe('parseTagsText', () => {
  it('splits on half and full width commas, trims, drops empties and duplicates', () => {
    expect(parseTagsText(' a, b，，A ,c ')).toEqual(['a', 'b', 'c']);
  });
  it('returns nothing for blank text', () => {
    expect(parseTagsText('  ')).toEqual([]);
  });
});

describe('resolveCategory', () => {
  it('maps blank text to uncategorised', () => {
    expect(resolveCategory('  ', categories)).toEqual({ category_id: null, category_custom: null });
  });
  it('maps a fixed category name, ignoring case', () => {
    expect(resolveCategory('meeting', categories)).toEqual({ category_id: 'c2', category_custom: null });
  });
  it('treats other text as a custom category, trimmed', () => {
    expect(resolveCategory(' 支援客戶 ', categories)).toEqual({ category_id: null, category_custom: '支援客戶' });
  });
  it('treats an inactive category as custom unless the event already uses it', () => {
    expect(resolveCategory('舊類別', categories)).toEqual({ category_id: null, category_custom: '舊類別' });
    expect(resolveCategory('舊類別', categories, 'c3')).toEqual({ category_id: 'c3', category_custom: null });
  });
});

describe('draftToInput', () => {
  it('builds an API input from a draft', () => {
    const draft = { ...emptyDraft('2026-12-01'), title: '  標題  ', what: 'x', category_text: '開發', tags_text: 'a, b' };
    expect(draftToInput(draft, categories)).toEqual({
      event_date: '2026-12-01',
      title: '標題',
      what: 'x',
      result: '',
      motivation: '',
      category_id: 'c1',
      category_custom: null,
      tag_names: ['a', 'b'],
      due_date: null,
      status_basic: 'done',
      status_agile: 'closed',
      links: [],
    });
  });

  it('carries due date, statuses and links', () => {
    const draft = {
      ...emptyDraft('2026-12-01'),
      what: 'x',
      due_date: '2026-12-20',
      status_basic: 'doing' as const,
      status_agile: 'active' as const,
      links_text: ['https://example.com/a', '設計稿 | https://example.com/b'].join('\n'),
    };
    expect(draftToInput(draft, categories)).toMatchObject({
      due_date: '2026-12-20',
      status_basic: 'doing',
      status_agile: 'active',
      links: [
        { url: 'https://example.com/a', title: '' },
        { url: 'https://example.com/b', title: '設計稿' },
      ],
    });
  });
});

describe('links text', () => {
  it('skips blank lines, trims, and splits the title at the last " | "', () => {
    const text = ['', '  https://a.example  ', '', 'A | B | https://b.example', ''].join('\n');
    expect(parseLinksText(text)).toEqual([
      { url: 'https://a.example', title: '' },
      { url: 'https://b.example', title: 'A | B' },
    ]);
  });

  it('round-trips through text', () => {
    const links = [
      { url: 'https://a.example', title: '' },
      { url: 'https://b.example', title: '標題' },
    ];
    expect(parseLinksText(linksToText(links))).toEqual(links);
  });
});
