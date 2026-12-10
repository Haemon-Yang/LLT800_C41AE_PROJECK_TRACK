import type { EventRecord } from '../types';
import { describe, expect, it } from 'vitest';
import {
  assignLanes,
  assignmentsFromEvents,
  eventAccess,
  countByQuick,
  daysUntilDue,
  editRules,
  isDueSoon,
  isOverdue,
  isSafeHttpUrl,
  sortAssignments,
  timelineRange,
  type Assignment,
} from './assignments';

function item(over: Partial<Assignment> & { id: string }): Assignment {
  return {
    title: 't',
    detail: '',
    assigner_id: 'lead',
    assignee_id: 'a',
    assigned_date: '2026-11-30',
    start_date: '2026-12-01',
    due_date: '2026-12-10',
    status_basic: 'doing',
    status_agile: 'active',
    full_control: false,
    links: [],
    ...over,
  };
}

describe('due state', () => {
  const today = '2026-12-08';
  it('overdue only when not done and past due', () => {
    expect(isOverdue(item({ id: '1', due_date: '2026-12-07' }), today)).toBe(true);
    expect(isOverdue(item({ id: '2', due_date: '2026-12-08' }), today)).toBe(false);
    expect(isOverdue(item({ id: '3', due_date: '2026-12-01', status_basic: 'done' }), today)).toBe(false);
  });
  it('counts days and due soon window', () => {
    expect(daysUntilDue(item({ id: '1', due_date: '2026-12-10' }), today)).toBe(2);
    expect(isDueSoon(item({ id: '1', due_date: '2026-12-11' }), today)).toBe(true);
    expect(isDueSoon(item({ id: '1', due_date: '2026-12-12' }), today)).toBe(false);
    expect(isDueSoon(item({ id: '1', due_date: '2026-12-09', status_basic: 'done' }), today)).toBe(false);
  });
  it('counts by quick filter', () => {
    const counts = countByQuick(
      [
        item({ id: '1', due_date: '2026-12-01' }),
        item({ id: '2', status_basic: 'done' }),
        item({ id: '3', status_basic: 'todo', due_date: '2026-12-09' }),
      ],
      today,
    );
    expect(counts).toEqual({ all: 3, doing: 1, done: 1, overdue: 1, soon: 1 });
  });
});

describe('assignLanes', () => {
  it('puts overlapping items in different lanes and reuses free lanes', () => {
    const { lanes, laneCount } = assignLanes([
      item({ id: 'a', start_date: '2026-12-01', due_date: '2026-12-05' }),
      item({ id: 'b', start_date: '2026-12-03', due_date: '2026-12-08' }),
      item({ id: 'c', start_date: '2026-12-06', due_date: '2026-12-09' }),
    ]);
    expect(lanes.get('a')).toBe(0);
    expect(lanes.get('b')).toBe(1);
    expect(lanes.get('c')).toBe(0);
    expect(laneCount).toBe(2);
  });
  it('treats a shared boundary day as overlap', () => {
    const { lanes } = assignLanes([
      item({ id: 'a', start_date: '2026-12-01', due_date: '2026-12-05' }),
      item({ id: 'b', start_date: '2026-12-05', due_date: '2026-12-06' }),
    ]);
    expect(lanes.get('b')).toBe(1);
  });
  it('has one lane when empty', () => {
    expect(assignLanes([]).laneCount).toBe(1);
  });
});

describe('timelineRange', () => {
  it('covers items and today with padding', () => {
    expect(timelineRange([item({ id: '1', start_date: '2026-12-01', due_date: '2026-12-10' })], '2026-12-08', 3)).toEqual({
      from: '2026-11-28',
      to: '2026-12-13',
    });
  });
});

describe('sortAssignments', () => {
  const names: Record<string, string> = { a: 'Amy', b: 'Bob' };
  it('sorts by due date and by assignee name', () => {
    const list = [
      item({ id: '1', due_date: '2026-12-20', assignee_id: 'b' }),
      item({ id: '2', due_date: '2026-12-10', assignee_id: 'a' }),
    ];
    expect(sortAssignments(list, 'due', 'asc', (id) => names[id] ?? id).map((i) => i.id)).toEqual(['2', '1']);
    expect(sortAssignments(list, 'assignee', 'desc', (id) => names[id] ?? id).map((i) => i.id)).toEqual(['1', '2']);
  });
});

describe('isSafeHttpUrl', () => {
  it('accepts http(s) only', () => {
    expect(isSafeHttpUrl('https://example.com/a')).toBe(true);
    expect(isSafeHttpUrl('http://example.com')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,x')).toBe(false);
    expect(isSafeHttpUrl('not a url')).toBe(false);
  });
});

describe('editRules', () => {
  it('reserves agile and content for the assigner unless delegated', () => {
    expect(editRules(item({ id: '1' })).agile).toBe('只有指派人');
    expect(editRules(item({ id: '1', full_control: true })).agile).toContain('已全權交付');
  });
});

import { applyAssignFilters, buildGraph, defaultAssignFilters, isDefaultAssignFilters, matchesFocus, toggleFocus } from './assignments';

describe('applyAssignFilters', () => {
  const list = [
    item({ id: '1', title: 'Login redesign', assignee_id: 'a', start_date: '2026-12-01', due_date: '2026-12-05' }),
    item({ id: '2', title: 'Backup', detail: 'nightly', assignee_id: 'b', status_basic: 'done', status_agile: 'closed', start_date: '2026-12-10', due_date: '2026-12-20' }),
  ];
  it('defaults keep everything', () => {
    expect(isDefaultAssignFilters(defaultAssignFilters())).toBe(true);
    expect(applyAssignFilters(list, defaultAssignFilters())).toHaveLength(2);
  });
  it('filters by date overlap, people, status and text', () => {
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), from: '2026-12-06' }).map((i) => i.id)).toEqual(['2']);
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), to: '2026-12-02' }).map((i) => i.id)).toEqual(['1']);
    const dated = [item({ id: 'x', assigned_date: '2026-12-02' }), item({ id: 'y', assigned_date: '2026-12-09' })];
    expect(applyAssignFilters(dated, { ...defaultAssignFilters(), assigned_from: '2026-12-02', assigned_to: '2026-12-02' }).map((i) => i.id)).toEqual(['x']);
    expect(applyAssignFilters(dated, { ...defaultAssignFilters(), assigned_from: '2026-12-03' }).map((i) => i.id)).toEqual(['y']);
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), assignee_ids: ['b'] }).map((i) => i.id)).toEqual(['2']);
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), basic: ['done'] }).map((i) => i.id)).toEqual(['2']);
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), agile: ['active'] }).map((i) => i.id)).toEqual(['1']);
    expect(applyAssignFilters(list, { ...defaultAssignFilters(), text: 'NIGHTLY' }).map((i) => i.id)).toEqual(['2']);
  });
});

describe('graph', () => {
  const list = [
    item({ id: '1', assigner_id: 'lead', assignee_id: 'a', due_date: '2026-12-01' }),
    item({ id: '2', assigner_id: 'lead', assignee_id: 'a', status_basic: 'done' }),
    item({ id: '3', assigner_id: 'lead', assignee_id: 'b' }),
  ];
  it('builds edges and node totals', () => {
    const g = buildGraph(list, '2026-12-08');
    expect(g.edges.find((e) => e.assignee === 'a')).toEqual({ assigner: 'lead', assignee: 'a', count: 2, overdue: 1 });
    expect(g.assigners).toHaveLength(1);
    expect(g.assigners[0]?.count).toBe(3);
    expect(g.assignees.find((n) => n.id === 'a')?.basic.done).toBe(1);
  });
  it('matches focus: none means all, several means any of them', () => {
    const [first] = list;
    expect(matchesFocus(first!, [])).toBe(true);
    expect(matchesFocus(first!, [{ assignee: 'b' }])).toBe(false);
    expect(matchesFocus(first!, [{ assigner: 'lead', assignee: 'a' }])).toBe(true);
    expect(matchesFocus(first!, [{ assignee: 'b' }, { assigner: 'lead' }])).toBe(true);
    expect(list.filter((i) => matchesFocus(i, [{ assignee: 'a' }, { assignee: 'b' }]))).toHaveLength(3);
  });
  it('toggles focus on and off', () => {
    const on = toggleFocus([], { assignee: 'a' });
    expect(on).toEqual([{ assignee: 'a' }]);
    expect(toggleFocus(on, { assigner: 'lead' })).toHaveLength(2);
    expect(toggleFocus(on, { assignee: 'a' })).toEqual([]);
  });
});

describe('events as assignments', () => {
  const base: EventRecord = {
    id: 'e1', project_id: 'p', user_id: 'lead', event_date: '2026-12-01', title: '', what: 'W', result: 'R', motivation: '',
    category_id: null, category_custom: null, due_date: null, status_basic: 'todo', status_agile: 'new', links: [],
    assignee_id: 'a', assigned_date: '2026-12-02', full_control: false, revision: 1, created_at: '', updated_at: '',
    deleted_at: null, tag_ids: [],
  };

  it('maps assigned events and uses the start date when there is no due date', () => {
    const [a] = assignmentsFromEvents([base]);
    expect(a).toMatchObject({ id: 'e1', title: 'W', assigner_id: 'lead', assignee_id: 'a', start_date: '2026-12-01', due_date: '2026-12-01', detail: '成果：R' });
  });

  it('skips events that are not assigned or are deleted', () => {
    const list = [base, { ...base, id: 'e2', assignee_id: null, assigned_date: null }, { ...base, id: 'e3', deleted_at: 'x' }];
    expect(assignmentsFromEvents(list).map((i) => i.id)).toEqual(['e1']);
  });

  it('computes access: owner all, assignee basic only unless full control, others nothing', () => {
    expect(eventAccess(base, 'lead')).toEqual({ content: true, basic: true, manage: true });
    expect(eventAccess(base, 'a')).toEqual({ content: false, basic: true, manage: false });
    expect(eventAccess({ ...base, full_control: true }, 'a')).toEqual({ content: true, basic: true, manage: false });
    expect(eventAccess({ ...base, full_control: true }, 'other')).toEqual({ content: false, basic: false, manage: false });
  });
});
