import { describe, expect, it } from 'vitest';
import { summarizeByUser } from './summary';
import type { TimelineEvent, TimelineUser } from '../types';

const users: TimelineUser[] = [
  { id: 'b', display_name: 'Bob' },
  { id: 'a', display_name: 'Alice' },
];

function ev(id: string, user_id: string, event_date: string): TimelineEvent {
  return { id, user_id, event_date, what: id };
}

describe('summarizeByUser', () => {
  it('counts events and finds the latest date per user, sorted by name', () => {
    const result = summarizeByUser(users, [
      ev('1', 'a', '2026-11-01'),
      ev('2', 'a', '2026-11-20'),
      ev('3', 'b', '2026-10-05'),
    ]);
    expect(result.map((r) => [r.user.display_name, r.event_count, r.latest_date])).toEqual([
      ['Alice', 2, '2026-11-20'],
      ['Bob', 1, '2026-10-05'],
    ]);
  });

  it('keeps users without events, with a null latest date', () => {
    const result = summarizeByUser(users, [ev('1', 'a', '2026-11-01')]);
    expect(result[1]).toMatchObject({ event_count: 0, latest_date: null });
  });
});
