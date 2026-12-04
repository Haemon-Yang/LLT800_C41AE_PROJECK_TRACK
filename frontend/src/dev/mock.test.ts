import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import type { Api } from '../api';
import { createMockApi, type KeyValueStore } from './mock';
import type { DevControls, EventInput, ImportRow } from '../types';

const TODAY = '2026-12-04';

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const input = (patch: Partial<EventInput> = {}): EventInput => ({
  event_date: '2026-12-01',
  what: '測試事件',
  result: '',
  motivation: '',
  category_id: null,
  category_custom: null,
  tag_names: [],
  ...patch,
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof ApiError ? error.code : 'other';
  }
  return 'no error';
}

let api: Api;
let controls: DevControls;
const P = 'p-board';
const RANGE = { project_id: P, from: '2000-01-01', to: TODAY, include_own_deleted: true };

beforeEach(() => {
  const mock = createMockApi({ store: memoryStore(), sessionStore: memoryStore(), delayMs: 0, today: () => TODAY });
  api = mock.api;
  controls = mock.controls;
  controls.setCurrentUserId('u-alice');
});

describe('permissions and versions', () => {
  it('rejects a write based on an old revision and leaves the event unchanged', async () => {
    const created = await api.createEvent(P, input());
    const updated = await api.updateEvent(created.id, 1, input({ what: '第二版' }));
    expect(updated.revision).toBe(2);
    expect(await codeOf(api.updateEvent(created.id, 1, input({ what: '過期的寫入' })))).toBe('version_conflict');
    const events = await api.listEvents(RANGE);
    expect(events.find((e) => e.id === created.id)?.what).toBe('第二版');
  });

  it('lets members and admins edit, delete and restore only their own events', async () => {
    const mine = await api.createEvent(P, input());
    for (const user of ['u-bob', 'u-mia']) {
      controls.setCurrentUserId(user);
      expect(await codeOf(api.updateEvent(mine.id, 1, input({ what: '亂改' })))).toBe('forbidden');
      expect(await codeOf(api.deleteEvent(mine.id, 1))).toBe('forbidden');
      expect(await codeOf(api.restoreEvent(mine.id, 1))).toBe('forbidden');
    }
  });

  it('hides other people deleted events entirely, but shows your own when asked', async () => {
    const mine = await api.createEvent(P, input({ what: '要刪除的' }));
    await api.deleteEvent(mine.id, 1);
    expect((await api.listEvents({ ...RANGE, include_own_deleted: false })).some((e) => e.id === mine.id)).toBe(false);
    expect((await api.listEvents(RANGE)).some((e) => e.id === mine.id)).toBe(true);

    controls.setCurrentUserId('u-bob');
    expect((await api.listEvents(RANGE)).some((e) => e.id === mine.id)).toBe(false);
    expect(await codeOf(api.listRevisions(mine.id))).toBe('not_found');
  });

  it('refuses to edit a deleted event until it is restored', async () => {
    const mine = await api.createEvent(P, input());
    const deleted = await api.deleteEvent(mine.id, 1);
    expect(await codeOf(api.updateEvent(mine.id, deleted.revision, input({ what: 'x' })))).toBe('validation');
    const restored = await api.restoreEvent(mine.id, deleted.revision);
    expect(restored.deleted_at).toBeNull();
  });
});

describe('revisions', () => {
  it('writes a revision for create, update, delete and restore, and skips no-op updates', async () => {
    const created = await api.createEvent(P, input());
    const same = await api.updateEvent(created.id, 1, input());
    expect(same.revision).toBe(1);
    const updated = await api.updateEvent(created.id, 1, input({ what: '改過' }));
    const deleted = await api.deleteEvent(created.id, updated.revision);
    await api.restoreEvent(created.id, deleted.revision);

    const revisions = await api.listRevisions(created.id);
    expect(revisions.map((r) => [r.revision, r.change_type])).toEqual([
      [4, 'restore'],
      [3, 'delete'],
      [2, 'update'],
      [1, 'create'],
    ]);
    expect(revisions[3]?.snapshot.what).toBe('測試事件');
    expect(revisions[2]?.snapshot.what).toBe('改過');
  });
});

describe('tags and validation', () => {
  it('attaches only the owner’s own tags, even when another user has the same tag name', async () => {
    controls.setCurrentUserId('u-bob');
    await api.createEvent(P, input({ tag_names: ['shared'] }));
    controls.setCurrentUserId('u-alice');
    const event = await api.createEvent(P, input({ tag_names: ['Shared'] }));
    const tags = await api.listTags();
    const attached = tags.filter((t) => event.tag_ids.includes(t.id));
    expect(attached).toHaveLength(1);
    expect(attached[0]?.user_id).toBe('u-alice');
  });

  it('rejects a fixed and a custom category together, future dates, and blank what', async () => {
    expect(await codeOf(api.createEvent(P, input({ category_id: 'c-dev', category_custom: 'x' })))).toBe('validation');
    expect(await codeOf(api.createEvent(P, input({ event_date: '2026-12-05' })))).toBe('validation');
    expect(await codeOf(api.createEvent(P, input({ what: ' ' })))).toBe('validation');
    expect(await codeOf(api.createEvent(P, input({ category_id: 'c-old' })))).toBe('validation');
  });
});

describe('import', () => {
  const row = (patch: Partial<ImportRow> = {}): ImportRow => ({
    event_date: '2026-12-01',
    what: '匯入的事件',
    result: '',
    motivation: '',
    category: '開發',
    tags: ['imp'],
    ...patch,
  });

  it('writes nothing when any row is invalid', async () => {
    const before = (await api.listEvents(RANGE)).length;
    const code = await codeOf(api.importEvents(P, [row(), row({ what: '第二筆' }), row({ event_date: '2026-12-31' })]));
    expect(code).toBe('validation');
    expect((await api.listEvents(RANGE)).length).toBe(before);
  });

  it('creates events owned by the importer, skips duplicates, and records a create revision', async () => {
    controls.setCurrentUserId('u-bob');
    const first = await api.importEvents(P, [row(), row(), row({ what: '另一筆', category: '自訂類別' })]);
    expect(first).toEqual({ created: 2, skipped_duplicates: 1 });
    const second = await api.importEvents(P, [row()]);
    expect(second).toEqual({ created: 0, skipped_duplicates: 1 });

    const imported = (await api.listEvents(RANGE)).filter((e) => e.what === '匯入的事件');
    expect(imported).toHaveLength(1);
    expect(imported[0]?.user_id).toBe('u-bob');
    expect(imported[0]?.category_id).toBe('c-dev');
    const revisions = await api.listRevisions(imported[0]?.id ?? '');
    expect(revisions.map((r) => r.change_type)).toEqual(['create']);
  });
});

describe('simulation modes', () => {
  it('fails every call in error mode', async () => {
    controls.setMode('error');
    expect(await codeOf(api.listEvents(RANGE))).toBe('network');
  });

  it('returns no events in empty mode', async () => {
    controls.setMode('empty');
    expect(await api.listEvents(RANGE)).toEqual([]);
  });
});

describe('projects', () => {
  it('lists only my projects and rejects reads and writes in projects I do not belong to', async () => {
    controls.setCurrentUserId('u-bob');
    expect((await api.listMyProjects()).map((p) => p.id)).toEqual(['p-board']);
    expect(await codeOf(api.listUsers('p-ops'))).toBe('forbidden');
    expect(await codeOf(api.listEvents({ ...RANGE, project_id: 'p-ops' }))).toBe('forbidden');
    expect(await codeOf(api.createEvent('p-ops', input()))).toBe('forbidden');
    expect(await codeOf(api.importEvents('p-ops', []))).toBe('forbidden');
  });

  it('keeps events of each project apart for a member of both', async () => {
    expect((await api.listMyProjects()).map((p) => p.id)).toEqual(['p-board', 'p-ops']);
    const created = await api.createEvent('p-ops', input({ what: '只在維運平台' }));
    expect(created.project_id).toBe('p-ops');
    const board = await api.listEvents({ ...RANGE, project_id: 'p-board' });
    const ops = await api.listEvents({ ...RANGE, project_id: 'p-ops' });
    expect(board.some((e) => e.id === created.id)).toBe(false);
    expect(ops.some((e) => e.id === created.id)).toBe(true);
    expect((await api.listUsers('p-ops')).map((u) => u.id).sort()).toEqual(['u-alice', 'u-carol', 'u-mia']);
  });
});
