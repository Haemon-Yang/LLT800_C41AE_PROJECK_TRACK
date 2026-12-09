import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, dateToDayNumber } from '../lib/dates';
import { isBackdropClick } from '../lib/dialog';
import {
  BASIC_STATUSES,
  agileStyle,
  applyAssignFilters,
  assignLanes,
  basicStyle,
  buildGraph,
  countByQuick,
  defaultAssignFilters,
  daysUntilDue,
  editRules,
  isDueSoon,
  isDefaultAssignFilters,
  isOverdue,
  isSafeHttpUrl,
  matchesFocus,
  matchesQuick,
  sortAssignments,
  toggleFocus,
  timelineRange,
  type AssignFilters,
  type Assignment,
  type GraphFocus,
  type QuickFilter,
  type SortKey,
} from '../lib/assignments';
import { truncate } from '../lib/format';
import type { DateString, Member } from '../types';
import { AssignFilterBar } from './AssignFilterBar';
import { AssignActions } from './AssignActions';
import { AssignGraph } from './AssignGraph';
import { Block } from './Block';
import { Icon, type IconName } from './Icon';
import { StatusBadge } from './StatusBadge';

const ZOOM_LEVELS = [
  { label: '月', pxPerDay: 6, tickEveryDays: 14 },
  { label: '週', pxPerDay: 18, tickEveryDays: 7 },
  { label: '日', pxPerDay: 40, tickEveryDays: 1 },
] as const;
const DEFAULT_ZOOM_INDEX = 1;
const LANE_HEIGHT = 30;
const LANE_PADDING = 8;
const RANGE_PAD_DAYS = 4;

const QUICK_CARDS: readonly { id: QuickFilter; label: string; icon: IconName; hint: string }[] = [
  { id: 'all', label: '全部指派', icon: 'assign', hint: '所有事項' },
  { id: 'doing', label: '進行中', icon: 'progress', hint: 'Basic：Doing' },
  { id: 'soon', label: '即將到期', icon: 'clock', hint: '3 天內，尚未完成' },
  { id: 'overdue', label: '已逾期', icon: 'alert', hint: '過了期限，尚未完成' },
  { id: 'done', label: '已完成', icon: 'check', hint: 'Basic：Done' },
];

interface AssignViewProps {
  items: readonly Assignment[];
  users: readonly Member[];
  today: DateString;
  meId: string;
  /** 我是這個 project 的 lead，可以新增指派。 */
  canAssign: boolean;
  onAssign: () => void;
  /** 資料有變動，需要重新載入。 */
  onChanged: () => void;
  onOpenEvent: (id: string, mode: 'view' | 'edit') => void;
}

interface SortHeaderProps {
  sort: { key: SortKey; direction: 'asc' | 'desc' };
  onToggle: (key: SortKey) => void;
  k: SortKey;
  children: React.ReactNode;
}

function SortHeader({ sort, onToggle, k, children }: SortHeaderProps) {
  const active = sort.key === k;
  return (
    <th aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sort-button sort-button-icon" onClick={() => onToggle(k)}>
        {children}
        <Icon name="sort" size={13} />
      </button>
    </th>
  );
}

function dueText(item: Assignment, today: DateString): string {
  if (item.status_basic === 'done') return '已完成';
  const days = daysUntilDue(item, today);
  if (days < 0) return `逾期 ${-days} 天`;
  if (days === 0) return '今天到期';
  return `剩 ${days} 天`;
}

/** 誰指派給誰、狀態如何：概況卡片、指派時間軸、指派清單三個區塊，點任何一筆開啟詳細。 */
export function AssignView({ items, users, today, meId, canAssign, onAssign, onChanged, onOpenEvent }: AssignViewProps) {
  const [filters, setFilters] = useState<AssignFilters>(defaultAssignFilters);
  const [filterOpen, setFilterOpen] = useState(false);
  const [focus, setFocus] = useState<GraphFocus[]>([]);
  const [quick, setQuick] = useState<QuickFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_ZOOM_INDEX);
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({ key: 'due', direction: 'asc' });

  const nameOf = useMemo(() => {
    const map = new Map(users.map((u) => [u.id, u.display_name]));
    return (id: string) => map.get(id) ?? '（已離開）';
  }, [users]);

  // 順序：篩選 → 卡片 → 關係圖聚焦。卡片數字反映篩選後的結果；關係圖反映篩選與卡片。
  const filtered = useMemo(() => applyAssignFilters(items, filters), [items, filters]);
  const counts = useMemo(() => countByQuick(filtered, today), [filtered, today]);
  const byCard = useMemo(() => filtered.filter((i) => matchesQuick(i, quick, today)), [filtered, quick, today]);
  const graph = useMemo(() => buildGraph(byCard, today), [byCard, today]);
  const visible = useMemo(() => byCard.filter((i) => matchesFocus(i, focus)), [byCard, focus]);
  const selected = selectedId === null ? null : (items.find((i) => i.id === selectedId) ?? null);

  const zoom = ZOOM_LEVELS[zoomIndex] ?? ZOOM_LEVELS[DEFAULT_ZOOM_INDEX]!;
  const range = useMemo(() => timelineRange(items, today, RANGE_PAD_DAYS), [items, today]);
  const startDay = dateToDayNumber(range.from);
  const dayCount = dateToDayNumber(range.to) - startDay + 1;
  const trackWidth = dayCount * zoom.pxPerDay;
  const todayX = (dateToDayNumber(today) - startDay) * zoom.pxPerDay + zoom.pxPerDay / 2;
  const ticks: DateString[] = [];
  for (let offset = 0; offset < dayCount; offset += zoom.tickEveryDays) ticks.push(addDays(range.from, offset));

  // 時間軸每列是被指派人；只列出有事項（目前篩選下）的人，再加上沒有事項的成員會讓畫面太空。
  const rows = useMemo(() => {
    const ids = new Set(visible.map((i) => i.assignee_id));
    return users
      .filter((u) => ids.has(u.id))
      .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh-TW'))
      .map((user) => {
        const own = visible.filter((i) => i.assignee_id === user.id);
        return { user, own, ...assignLanes(own) };
      });
  }, [visible, users]);

  const sorted = useMemo(() => sortAssignments(visible, sort.key, sort.direction, nameOf), [visible, sort, nameOf]);

  function toggleSort(key: SortKey) {
    setSort((prev) => (prev.key === key ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' }));
  }

  return (
    <>
      <Block
        title="篩選"
        subtitle={isDefaultAssignFilters(filters) ? undefined : '已套用篩選條件'}
        collapse={{ open: filterOpen, onToggle: () => setFilterOpen((open) => !open) }}
      >
        <AssignFilterBar
          filters={filters}
          users={users}
          onChange={setFilters}
          onClear={() => {
            setFilters(defaultAssignFilters());
            setQuick('all');
            setFocus([]);
          }}
        />
      </Block>

      <Block
        title="指派概況"
        subtitle={`符合篩選 ${filtered.length} 筆（共 ${items.length} 筆）；點卡片可只看該類事項`}
        actions={
          canAssign ? (
            <button type="button" className="button button-primary" onClick={onAssign}>
              <Icon name="plus" size={16} />
              新增指派
            </button>
          ) : undefined
        }
      >
        <ul className="card-grid assign-stats">
          {QUICK_CARDS.map((card) => (
            <li key={card.id}>
              <button
                type="button"
                className={`card card-button assign-stat assign-stat-${card.id}`}
                aria-pressed={quick === card.id}
                onClick={() => setQuick(card.id)}
              >
                <span className="assign-stat-icon">
                  <Icon name={card.icon} size={20} />
                </span>
                <span className="assign-stat-body">
                  <span className="assign-stat-label">{card.label}</span>
                  <span className="card-number">{counts[card.id]}</span>
                  <span className="muted assign-stat-hint">{card.hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Block>

      <Block
        title="指派關係圖"
        subtitle="左邊是指派人，右邊是被指派人；連線越粗筆數越多。點人或連線可多選，下方只看選到的；再點一次取消"
      >
        {graph.edges.length === 0 ? (
          <p className="muted assign-empty">這個條件下沒有事項。</p>
        ) : (
          <>
            <ul className="legend assign-legend" aria-label="關係圖說明">
              <li>
                <span className="legend-bar" style={{ background: '#3f8f4f' }} />
                Done
              </li>
              <li>
                <span className="legend-bar" style={{ background: '#0e7c86' }} />
                Doing
              </li>
              <li>
                <span className="legend-bar" style={{ background: '#c9c2b3' }} />
                To Do
              </li>
              <li>
                <span className="legend-bar legend-bar-overdue" />
                <Icon name="alert" size={13} />
                該連線有逾期事項
              </li>
            </ul>
            <AssignGraph
              assigners={graph.assigners}
              assignees={graph.assignees}
              edges={graph.edges}
              nameOf={nameOf}
              focus={focus}
              onToggle={(next) => setFocus((current) => toggleFocus(current, next))}
            />
            {focus.length > 0 && (
              <p className="graph-focus-note" role="status">
                <Icon name="detail" size={14} />
                目前只看（符合其中任一項）：
                {focus
                  .map((f) =>
                    f.assigner !== undefined && f.assignee !== undefined
                      ? `${nameOf(f.assigner)} → ${nameOf(f.assignee)}`
                      : f.assigner !== undefined
                        ? `${nameOf(f.assigner)} 指派出去的`
                        : `指派給 ${nameOf(f.assignee ?? '')} 的`,
                  )
                  .join('、')}
                （共 {visible.length} 筆）
              </p>
            )}
          </>
        )}
      </Block>

      <Block
        title="指派時間軸"
        subtitle="每一列是被指派人；長條從開始日到期限，顏色是 Basic 狀態"
        actions={
          <div role="group" aria-label="縮放">
            {ZOOM_LEVELS.map((level, index) => (
              <button key={level.label} type="button" aria-pressed={index === zoomIndex} onClick={() => setZoomIndex(index)}>
                {level.label}
              </button>
            ))}
          </div>
        }
      >
        <ul className="legend assign-legend" aria-label="圖例">
          {BASIC_STATUSES.map((s) => (
            <li key={s.id}>
              <span className="legend-bar" style={{ background: s.color }} />
              <Icon name={s.icon} size={13} />
              {s.label}
            </li>
          ))}
          <li>
            <span className="legend-bar legend-bar-overdue" />
            <Icon name="alert" size={13} />
            已逾期
          </li>
          <li>
            <span className="legend-today" />
            今天
          </li>
          <li>
            <Icon name="unlock" size={13} />
            已全權交付
          </li>
        </ul>
        {rows.length === 0 ? (
          <p className="muted assign-empty">這個條件下沒有事項。</p>
        ) : (
          <div className="timeline-scroll assign-scroll" tabIndex={0} aria-label="指派時間軸">
            <div className="timeline-row timeline-header">
              <div className="timeline-name timeline-corner">被指派人</div>
              <div className="timeline-track" style={{ width: trackWidth }}>
                {ticks.map((tick) => (
                  <span key={tick} className="timeline-tick" style={{ left: (dateToDayNumber(tick) - startDay) * zoom.pxPerDay }}>
                    {tick.slice(5)}
                  </span>
                ))}
                <span className="assign-today assign-today-head" style={{ left: todayX }} />
              </div>
            </div>
            {rows.map((row) => (
              <div className="timeline-row" key={row.user.id} style={{ height: row.laneCount * LANE_HEIGHT + LANE_PADDING * 2 }}>
                <div className="timeline-name assign-name">
                  <span className="assign-avatar" aria-hidden="true">
                    {row.user.display_name.slice(0, 1)}
                  </span>
                  <span className="assign-name-text">{row.user.display_name}</span>
                  <span className="assign-name-count">{row.own.length}</span>
                </div>
                <div className="timeline-track" style={{ width: trackWidth }}>
                  {ticks.map((tick) => (
                    <span key={tick} className="assign-gridline" style={{ left: (dateToDayNumber(tick) - startDay) * zoom.pxPerDay }} />
                  ))}
                  <span className="assign-today" style={{ left: todayX }} />
                  {row.own.map((item) => {
                    const style = basicStyle(item.status_basic);
                    const overdue = isOverdue(item, today);
                    const left = (dateToDayNumber(item.start_date) - startDay) * zoom.pxPerDay;
                    const width = Math.max((dateToDayNumber(item.due_date) - dateToDayNumber(item.start_date) + 1) * zoom.pxPerDay, 28);
                    const classes = ['assign-bar'];
                    if (overdue) classes.push('is-overdue');
                    if (item.status_basic === 'done') classes.push('is-done');
                    if (item.id === selectedId) classes.push('is-selected');
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={classes.join(' ')}
                        style={{ left, width, top: LANE_PADDING + (row.lanes.get(item.id) ?? 0) * LANE_HEIGHT, '--bar': style.color } as React.CSSProperties}
                        title={`${item.title}\n${item.start_date} ～ ${item.due_date}｜${style.label}／${agileStyle(item.status_agile).label}｜${dueText(item, today)}`}
                        aria-label={`${row.user.display_name}，${item.title}，${item.start_date} 到 ${item.due_date}，${style.label}，${agileStyle(item.status_agile).label}，${dueText(item, today)}`}
                        onClick={() => setSelectedId(item.id)}
                      >
                        <Icon name={overdue ? 'alert' : style.icon} size={13} />
                        <span className="assign-bar-text">{item.title}</span>
                        {item.full_control && <Icon name="unlock" size={12} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Block>

      <Block title="指派清單" subtitle={`${sorted.length} 筆；點事項名稱查看詳細`}>
        {sorted.length === 0 ? (
          <p className="muted assign-empty">這個條件下沒有事項。</p>
        ) : (
          <div className="table-wrap">
            <table className="records-table assign-table">
              <thead>
                <tr>
                  <SortHeader sort={sort} onToggle={toggleSort} k="title">事項</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="assignee">被指派人</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="assigner">指派人</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="assigned">指派日</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="start">開始</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="due">期限</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="basic">Basic</SortHeader>
                  <SortHeader sort={sort} onToggle={toggleSort} k="agile">Agile</SortHeader>
                  <th>附註</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((item) => {
                  const overdue = isOverdue(item, today);
                  const soon = isDueSoon(item, today);
                  return (
                    <tr key={item.id} className={overdue ? 'assign-row-overdue' : undefined}>
                      <td>
                        <button type="button" className="assign-title-button" onClick={() => setSelectedId(item.id)}>
                          <Icon name="detail" size={15} />
                          {truncate(item.title, 60)}
                        </button>
                      </td>
                      <td>{nameOf(item.assignee_id)}</td>
                      <td>{nameOf(item.assigner_id)}</td>
                      <td>{item.assigned_date}</td>
                      <td>{item.start_date}</td>
                      <td>
                        {item.due_date}
                        <span className={overdue ? 'due-note due-note-overdue' : soon ? 'due-note due-note-soon' : 'due-note'}>
                          {overdue && <Icon name="alert" size={12} />}
                          {dueText(item, today)}
                        </span>
                      </td>
                      <td>
                        <StatusBadge style={basicStyle(item.status_basic)} />
                      </td>
                      <td>
                        <StatusBadge style={agileStyle(item.status_agile)} />
                      </td>
                      <td className="assign-notes">
                        {item.full_control && (
                          <span className="note-icon" title="已全權交付給被指派人">
                            <Icon name="unlock" size={15} />
                            <span className="visually-hidden">已全權交付</span>
                          </span>
                        )}
                        {item.links.length > 0 && (
                          <span className="note-icon" title={`${item.links.length} 個連結`}>
                            <Icon name="link" size={15} />
                            {item.links.length}
                            <span className="visually-hidden">個連結</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Block>

      {selected && (
        <AssignDetail
          item={selected}
          today={today}
          nameOf={nameOf}
          meId={meId}
          users={users}
          onClose={() => setSelectedId(null)}
          onChanged={onChanged}
          onOpenEvent={(id, mode) => {
            setSelectedId(null);
            onOpenEvent(id, mode);
          }}
        />
      )}
    </>
  );
}

interface AssignDetailProps {
  item: Assignment;
  today: DateString;
  nameOf: (id: string) => string;
  meId: string;
  users: readonly Member[];
  onClose: () => void;
  onChanged: () => void;
  onOpenEvent: (id: string, mode: 'view' | 'edit') => void;
}

function AssignDetail({ item, today, nameOf, meId, users, onClose, onChanged, onOpenEvent }: AssignDetailProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const rules = editRules(item);
  const overdue = isOverdue(item, today);

  return (
    <dialog
      ref={ref}
      className="dialog dialog-wide"
      aria-labelledby="assign-detail-title"
      onClose={onClose}
      onClick={(event) => isBackdropClick(event) && onClose()}
    >
      <div className="panel-header">
        <div className="panel-title">
          <h2 id="assign-detail-title">{item.title}</h2>
          <p className="block-subtitle">
            {nameOf(item.assigner_id)} <Icon name="assign" size={13} /> {nameOf(item.assignee_id)}
          </p>
        </div>
        <button type="button" className="icon-button" aria-label="關閉" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="panel-body assign-detail">
        <div className="assign-detail-badges">
          <StatusBadge style={basicStyle(item.status_basic)} prefix="Basic" />
          <StatusBadge style={agileStyle(item.status_agile)} prefix="Agile" />
          <span className={overdue ? 'due-note due-note-overdue' : 'due-note'}>
            {overdue && <Icon name="alert" size={12} />}
            {dueText(item, today)}
          </span>
        </div>
        <dl className="detail-grid">
          <dt>指派人</dt>
          <dd>{nameOf(item.assigner_id)}（事件擁有者）</dd>
          <dt>被指派人</dt>
          <dd>{nameOf(item.assignee_id)}</dd>
          <dt>指派日</dt>
          <dd>{item.assigned_date}</dd>
          <dt>開始日</dt>
          <dd>{item.start_date}</dd>
          <dt>期限</dt>
          <dd>{item.due_date}</dd>
          <dt>內容</dt>
          <dd className="plain-text">{item.detail === '' ? '（沒有補充說明）' : item.detail}</dd>
          <dt>連結</dt>
          <dd>
            {item.links.length === 0 ? (
              <span className="muted">（沒有連結）</span>
            ) : (
              <ul className="link-list">
                {item.links.map((link) => (
                  <li key={link.url}>
                    <Icon name="link" size={14} />
                    {isSafeHttpUrl(link.url) ? (
                      <a href={link.url} target="_blank" rel="noopener noreferrer">
                        {link.title === '' ? link.url : link.title}
                      </a>
                    ) : (
                      <span>{link.title === '' ? link.url : link.title}（網址不安全，已停用）</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </dl>

        <section className="assign-rules" aria-label="誰能修改">
          <h3>
            <Icon name={item.full_control ? 'unlock' : 'lock'} size={16} />
            誰能修改
          </h3>
          <dl className="detail-grid">
            <dt>Basic 狀態</dt>
            <dd>{rules.basic}</dd>
            <dt>Agile 狀態</dt>
            <dd>{rules.agile}</dd>
            <dt>內容與日期</dt>
            <dd>{rules.content}</dd>
          </dl>
        </section>

        {item.revision === undefined ? (
          <div className="button-row">
            <button type="button" className="button" onClick={onClose}>
              關閉
            </button>
          </div>
        ) : (
          <AssignActions item={item} meId={meId} users={users} onChanged={onChanged} onOpenEvent={onOpenEvent} />
        )}
      </div>
    </dialog>
  );
}
