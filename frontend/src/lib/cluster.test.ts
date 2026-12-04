import { describe, expect, it } from 'vitest';
import { clusterEvents, dayToX } from './cluster';
import { dateToDayNumber } from './dates';
import type { TimelineEvent } from '../types';

function ev(id: string, event_date: string): TimelineEvent {
  return { id, user_id: 'u1', event_date, what: id };
}

const START = dateToDayNumber('2026-11-01');

describe('clusterEvents', () => {
  it('keeps distant events separate', () => {
    const result = clusterEvents([ev('a', '2026-11-01'), ev('b', '2026-11-20')], START, 12, 24);
    expect(result.map((c) => c.events.length)).toEqual([1, 1]);
  });

  it('merges events closer than the minimum gap, regardless of input order', () => {
    const result = clusterEvents([ev('c', '2026-11-02'), ev('a', '2026-11-01'), ev('b', '2026-11-01')], START, 12, 24);
    expect(result).toHaveLength(1);
    expect(result[0]?.events.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('expands when zoomed in so the same events no longer merge', () => {
    const events = [ev('a', '2026-11-01'), ev('b', '2026-11-03')];
    expect(clusterEvents(events, START, 4, 24)).toHaveLength(1);
    expect(clusterEvents(events, START, 30, 24)).toHaveLength(2);
  });

  it('does not chain far-apart events into one cluster through intermediate ones', () => {
    const events = ['01', '02', '03', '04', '05', '06'].map((d) => ev(d, `2026-11-${d}`));
    const result = clusterEvents(events, START, 10, 25);
    expect(result.length).toBeGreaterThan(1);
  });

  it('places a marker at the centre of its day cell', () => {
    expect(dayToX(START + 2, START, 12)).toBe(30);
  });
});
