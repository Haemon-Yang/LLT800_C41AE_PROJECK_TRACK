import { useEffect, useRef, useState } from 'react';
import { MARKER_MIN_GAP_PX, NEUTRAL_MARKER_COLOR } from '../config';
import { clusterEvents } from '../lib/cluster';
import { addDays, dateToDayNumber } from '../lib/dates';
import { categoryLabel } from '../lib/draft';
import { safeColor, truncate } from '../lib/format';
import type { Category, DateString, EventRecord, TimelineUser } from '../types';

const ZOOM_LEVELS = [
  { label: '月', pxPerDay: 6, tickEveryDays: 14 },
  { label: '週', pxPerDay: 16, tickEveryDays: 7 },
  { label: '日', pxPerDay: 40, tickEveryDays: 1 },
] as const;

const DEFAULT_ZOOM_INDEX = 1;

interface TimelineProps {
  users: readonly TimelineUser[];
  events: readonly EventRecord[];
  categories: readonly Category[];
  categoriesById: ReadonlyMap<string, Category>;
  startDate: DateString;
  endDate: DateString;
  selectedId: string | null;
  onSelect: (events: EventRecord[]) => void;
}

function eventColor(event: EventRecord, categoriesById: ReadonlyMap<string, Category>): string {
  const category = event.category_id === null ? undefined : categoriesById.get(event.category_id);
  return category ? safeColor(category.color, NEUTRAL_MARKER_COLOR) : NEUTRAL_MARKER_COLOR;
}

/** 游標停在標記上這麼久（毫秒）才顯示浮動說明，避免滑過時一直閃。 */
const TOOLTIP_DELAY_MS = 350;
const TOOLTIP_MAX_ITEMS = 5;

interface HoverInfo {
  /** 標記底部中央的位置（視窗座標）。 */
  x: number;
  y: number;
  userName: string;
  events: EventRecord[];
}

export function Timeline({
  users,
  events,
  categories,
  categoriesById,
  startDate,
  endDate,
  selectedId,
  onSelect,
}: TimelineProps) {
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_ZOOM_INDEX);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);

  function showTooltipSoon(target: HTMLElement, userName: string, clusterEvents: EventRecord[]) {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      const rect = target.getBoundingClientRect();
      setHover({ x: rect.left + rect.width / 2, y: rect.bottom, userName, events: clusterEvents });
    }, TOOLTIP_DELAY_MS);
  }

  function hideTooltip() {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  }

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const zoom = ZOOM_LEVELS[zoomIndex] ?? ZOOM_LEVELS[DEFAULT_ZOOM_INDEX];
  const startDay = dateToDayNumber(startDate);
  const dayCount = dateToDayNumber(endDate) - startDay + 1;
  const trackWidth = dayCount * zoom.pxPerDay;

  const ticks: DateString[] = [];
  for (let offset = 0; offset < dayCount; offset += zoom.tickEveryDays) {
    ticks.push(addDays(startDate, offset));
  }

  const sortedUsers = [...users].sort((a, b) => a.display_name.localeCompare(b.display_name));
  const anyDeleted = events.some((e) => e.deleted_at !== null);

  return (
    <div>
      <div className="timeline-toolbar">
        <div role="group" aria-label="縮放">
          {ZOOM_LEVELS.map((level, index) => (
            <button key={level.label} type="button" aria-pressed={index === zoomIndex} onClick={() => setZoomIndex(index)}>
              {level.label}
            </button>
          ))}
        </div>
        <ul className="legend" aria-label="圖例">
          {categories
            .filter((c) => c.is_active)
            .map((c) => (
              <li key={c.id}>
                <span className="legend-dot" style={{ background: safeColor(c.color, NEUTRAL_MARKER_COLOR) }} />
                {c.name}
              </li>
            ))}
          <li>
            <span className="legend-dot" style={{ background: NEUTRAL_MARKER_COLOR }} />
            自行輸入／未分類／多類別合併
          </li>
          {anyDeleted && (
            <li>
              <span className="legend-dot legend-dot-deleted" />
              已刪除
            </li>
          )}
        </ul>
      </div>
      {hover && (
        <div
          className="marker-tooltip"
          role="tooltip"
          style={{ left: Math.min(Math.max(hover.x, 170), window.innerWidth - 170), top: hover.y + 8 }}
        >
          <p className="marker-tooltip-title">
            {hover.userName}　{hover.events.length > 1 ? `${hover.events.length} 筆事件` : hover.events[0]?.event_date}
          </p>
          <ul>
            {hover.events.slice(0, TOOLTIP_MAX_ITEMS).map((event) => {
              const category = event.category_id === null ? undefined : categoriesById.get(event.category_id);
              return (
                <li key={event.id}>
                  <span
                    className="legend-dot"
                    style={{ background: category ? safeColor(category.color, NEUTRAL_MARKER_COLOR) : NEUTRAL_MARKER_COLOR }}
                  />
                  <span className="marker-tooltip-text">
                    {hover.events.length > 1 && <span className="muted">{event.event_date}　</span>}
                    <strong>{categoryLabel(event, categoriesById) ?? '未分類'}</strong>
                    {event.deleted_at !== null && <span className="muted">（已刪除）</span>}
                    <br />
                    {event.title === '' ? truncate(event.what, 60) : truncate(event.title, 60)}
                    {event.result !== '' && (
                      <>
                        <br />
                        <span className="muted">成果：{truncate(event.result, 40)}</span>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {hover.events.length > TOOLTIP_MAX_ITEMS && <p className="muted">還有 {hover.events.length - TOOLTIP_MAX_ITEMS} 筆…</p>}
          <p className="muted marker-tooltip-hint">點一下查看詳細</p>
        </div>
      )}
      <div className="timeline-scroll" tabIndex={0} aria-label="時間軸" onScroll={hideTooltip}>
        <div className="timeline-row timeline-header">
          <div className="timeline-name timeline-corner">人員</div>
          <div className="timeline-track" style={{ width: trackWidth }}>
            {ticks.map((tick) => (
              <span
                key={tick}
                className="timeline-tick"
                style={{ left: (dateToDayNumber(tick) - startDay) * zoom.pxPerDay }}
              >
                {tick.slice(5)}
              </span>
            ))}
          </div>
        </div>
        {sortedUsers.map((user) => {
          const userEvents = events.filter((e) => e.user_id === user.id);
          const clusters = clusterEvents(userEvents, startDay, zoom.pxPerDay, MARKER_MIN_GAP_PX);
          return (
            <div className="timeline-row" key={user.id}>
              <div className="timeline-name">{user.display_name}</div>
              <div className="timeline-track" style={{ width: trackWidth }}>
                {clusters.map((cluster) => {
                  const first = cluster.events[0];
                  if (!first) return null;
                  const count = cluster.events.length;
                  const colors = new Set(cluster.events.map((e) => eventColor(e, categoriesById)));
                  const color = colors.size === 1 ? eventColor(first, categoriesById) : NEUTRAL_MARKER_COLOR;
                  const label = categoryLabel(first, categoriesById) ?? '未分類';
                  const summary =
                    count === 1
                      ? `${first.event_date}，${truncate(first.what, 40)}，${label}`
                      : `${first.event_date} 起共 ${count} 筆事件`;
                  const classes = ['timeline-marker'];
                  if (cluster.events.every((e) => e.deleted_at !== null)) classes.push('is-deleted');
                  if (cluster.events.some((e) => e.id === selectedId)) classes.push('is-selected');
                  return (
                    <button
                      key={first.id}
                      type="button"
                      className={classes.join(' ')}
                      style={{ left: cluster.x, background: color, borderColor: color }}
                      aria-label={`${user.display_name}，${summary}`}
                      onMouseEnter={(e) => showTooltipSoon(e.currentTarget, user.display_name, cluster.events)}
                      onMouseLeave={hideTooltip}
                      onFocus={(e) => showTooltipSoon(e.currentTarget, user.display_name, cluster.events)}
                      onBlur={hideTooltip}
                      onClick={() => {
                        hideTooltip();
                        onSelect(cluster.events);
                      }}
                    >
                      {count > 1 ? count : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
