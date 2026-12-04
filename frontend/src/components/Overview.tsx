import type { Lookups } from '../appData';
import { categoryLabel } from '../lib/draft';
import { truncate } from '../lib/format';
import { summarizeByUser } from '../lib/summary';
import { Block } from './Block';
import type { EventRecord, Profile } from '../types';

const RECENT_COUNT = 8;

interface OverviewProps {
  users: readonly Profile[];
  events: readonly EventRecord[];
  lookups: Lookups;
  from: string;
  to: string;
  onOpen: (id: string) => void;
  /** 開啟多筆事件的清單視窗（點成員卡片用）。 */
  onOpenMany: (list: { ids: string[]; title: string; subtitle: string }) => void;
}

/** 目前範圍與篩選下：每人的事件筆數與最近一筆，以及最近的幾筆事件。 */
export function Overview({ users, events, lookups, from, to, onOpen, onOpenMany }:OverviewProps) {
  const live = events.filter((e) => e.deleted_at === null);
  const rows = summarizeByUser(users, live);
  const recent = [...live].sort((a, b) => b.event_date.localeCompare(a.event_date) || b.id.localeCompare(a.id)).slice(0, RECENT_COUNT);

  return (
    <>
      <Block title="各成員概況" subtitle={`${from} 至 ${to}`}>
        <ul className="card-grid">
          {rows.map((row) => (
            <li key={row.user.id}>
              <button
                type="button"
                className="card card-button"
                disabled={row.event_count === 0}
                aria-label={`查看 ${row.user.display_name} 的 ${row.event_count} 筆事件`}
                onClick={() => {
                  const ids = live
                    .filter((e) => e.user_id === row.user.id)
                    .sort((a, b) => b.event_date.localeCompare(a.event_date) || b.id.localeCompare(a.id))
                    .map((e) => e.id);
                  onOpenMany({
                    ids,
                    title: `${row.user.display_name} 的事件`,
                    subtitle: `${from} 至 ${to}・共 ${ids.length} 筆`,
                  });
                }}
              >
                <h3>{row.user.display_name}</h3>
                <p className="card-number">{row.event_count}</p>
                <p>筆事件，最近一筆：{row.latest_date ?? '無'}</p>
              </button>
            </li>
          ))}
        </ul>
      </Block>

      <Block title="最近的事件" subtitle={`最新 ${RECENT_COUNT} 筆`}>
        <ul className="recent-list">
          {recent.map((event) => (
            <li key={event.id}>
              <button type="button" className="list-item" onClick={() => onOpen(event.id)}>
                <span className="list-item-date">{event.event_date}</span>
                <span className="list-item-who">{lookups.usersById.get(event.user_id)?.display_name ?? ''}</span>
                <span className="plain-text list-item-what">{truncate(event.what, 80)}</span>
                <span className="muted">{categoryLabel(event, lookups.categoriesById) ?? '未分類'}</span>
              </button>
            </li>
          ))}
        </ul>
      </Block>
    </>
  );
}
