import { useState } from 'react';
import { api } from '../api';
import { userMessage } from '../api/errors';
import { eventAccess } from '../lib/assignments';
import { categoryLabel } from '../lib/draft';
import { NEUTRAL_MARKER_COLOR } from '../config';
import { safeColor } from '../lib/format';
import { Block } from './Block';
import { ConfirmDialog, deleteMessage } from './ConfirmDialog';
import { BasicStatusPicker } from './AssignActions';
import { Icon } from './Icon';
import { StatusPair } from './StatusBadge';
import type { PanelContext } from './EventPanel';
import type { BasicStatus, EventRecord } from '../types';

interface MineViewProps {
  /** 已套用篩選、且是自己的或指派給自己的事件。 */
  events: readonly EventRecord[];
  ctx: PanelContext;
  from: string;
  to: string;
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onChanged: () => void;
}

/** 登入者自己做了什麼：概況加上依日期排列的事件。 */
export function MineView({ events, ctx, from, to, onOpen, onEdit, onChanged }: MineViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<EventRecord | null>(null);
  const live = events.filter((e) => e.deleted_at === null);

  const countsByCategory = new Map<string, number>();
  for (const event of live) {
    const label = categoryLabel(event, ctx.categoriesById) ?? '未分類';
    countsByCategory.set(label, (countsByCategory.get(label) ?? 0) + 1);
  }
  const latest = live.reduce<string | null>((max, e) => (max === null || e.event_date > max ? e.event_date : max), null);

  const meId = ctx.me.id;
  const nameOf = (id: string) => ctx.usersById.get(id)?.display_name ?? '未知使用者';
  // 指派給我的：還沒完成的在前，再依期限。
  const assignedToMe = live
    .filter((e) => e.assignee_id === meId)
    .sort(
      (a, b) =>
        Number(a.status_basic === 'done') - Number(b.status_basic === 'done') ||
        (a.due_date ?? '9999-99-99').localeCompare(b.due_date ?? '9999-99-99') ||
        a.id.localeCompare(b.id),
    );

  async function pickBasic(event: EventRecord, status: BasicStatus) {
    try {
      await api.setBasicStatus(event.id, event.revision, status);
      setNotice(null);
    } catch (error) {
      setNotice(userMessage(error));
    }
    onChanged();
  }

  const sorted = [...events].sort((a, b) => b.event_date.localeCompare(a.event_date) || b.id.localeCompare(a.id));
  const groups = new Map<string, EventRecord[]>();
  for (const event of sorted) groups.set(event.event_date, [...(groups.get(event.event_date) ?? []), event]);

  async function removeOrRestore(event: EventRecord) {
    try {
      if (event.deleted_at === null) await api.deleteEvent(event.id, event.revision);
      else await api.restoreEvent(event.id, event.revision);
      setNotice(null);
    } catch (error) {
      setNotice(userMessage(error));
    }
    onChanged();
  }

  return (
    <>
      <Block title="我的概況" subtitle={`${ctx.me.display_name}，${from} 至 ${to}`}>
        <div className="stat-row">
          <div className="card">
            <p className="card-number">{live.length}</p>
            <p>筆事件</p>
          </div>
          <div className="card">
            <p className="card-number card-number-small">{latest ?? '無'}</p>
            <p>最近一筆</p>
          </div>
        </div>
        {countsByCategory.size > 0 && (
          <ul className="chip-row" aria-label="各類別筆數">
            {[...countsByCategory.entries()].map(([label, count]) => (
              <li key={label} className="tag-pill">
                {label}　{count}
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title="指派給我的工作" subtitle={assignedToMe.length === 0 ? '目前沒有人指派工作給你' : `共 ${assignedToMe.length} 筆；內容由指派人負責，你可以改 Basic 狀態`}>
        {assignedToMe.length > 0 && (
          <ul className="entry-list">
            {assignedToMe.map((event) => (
              <li key={event.id} className="entry">
                <div className="entry-head">
                  <strong className="plain-text">{event.title === '' ? event.what : event.title}</strong>
                  {event.full_control && <span className="tag-pill">全權交付</span>}
                  <span className="toolbar-spacer" />
                  <button type="button" className="icon-button" aria-label={`查看詳細：${event.what.slice(0, 20)}`} title="詳細與修改歷史" onClick={() => onOpen(event.id)}>
                    <Icon name="detail" size={18} />
                  </button>
                </div>
                <p className="entry-line assigned-meta muted">
                  {nameOf(event.user_id)} 於 {event.assigned_date ?? event.event_date} 指派　開始 {event.event_date}　期限 {event.due_date ?? '未訂'}
                </p>
                <div className="entry-head assigned-status">
                  <StatusPair basic={event.status_basic} agile={event.status_agile} />
                  <span className="toolbar-spacer" />
                  <BasicStatusPicker value={event.status_basic} onPick={(status) => void pickBasic(event, status)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title="我的事件">
        {notice && (
          <p className="notice notice-error" role="alert">
            {notice}
          </p>
        )}
        {[...groups.entries()].map(([date, items]) => (
          <section key={date} className="day-group" aria-label={date}>
            <h3 className="day-title">{date}</h3>
            <ul className="entry-list">
              {items.map((event) => {
                const label = categoryLabel(event, ctx.categoriesById);
                const category = event.category_id === null ? undefined : ctx.categoriesById.get(event.category_id);
                const tagNames = event.tag_ids.flatMap((id) => ctx.tagsById.get(id)?.name ?? []);
                const isDeleted = event.deleted_at !== null;
                const access = eventAccess(event, meId);
                const assignedBy = event.assignee_id === meId && event.user_id !== meId ? nameOf(event.user_id) : null;
                return (
                  <li key={event.id} className={isDeleted ? 'entry entry-deleted' : 'entry'}>
                    <div className="entry-head">
                      <span className="legend-dot" style={{ background: category ? safeColor(category.color, NEUTRAL_MARKER_COLOR) : NEUTRAL_MARKER_COLOR }} />
                      <strong>{label ?? '未分類'}</strong>
                      {tagNames.map((name) => (
                        <span key={name} className="tag-pill">
                          {name}
                        </span>
                      ))}
                      {assignedBy !== null && <span className="tag-pill tag-pill-assigned">{assignedBy} 指派給我</span>}
                      {event.assignee_id !== null && event.user_id === meId && <span className="tag-pill tag-pill-assigned">已指派給 {nameOf(event.assignee_id)}</span>}
                      {isDeleted && <span className="tag-pill">已刪除</span>}
                      <span className="toolbar-spacer" />
                      <button type="button" className="icon-button" aria-label={`查看詳細與歷史：${event.what.slice(0, 20)}`} title="詳細與修改歷史" onClick={() => onOpen(event.id)}>
                        <Icon name="detail" size={18} />
                      </button>
                      {!isDeleted && access.content && (
                        <button type="button" className="icon-button" aria-label={`編輯：${event.what.slice(0, 20)}`} title="編輯" onClick={() => onEdit(event.id)}>
                          <Icon name="edit" size={18} />
                        </button>
                      )}
                      {access.manage && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`${isDeleted ? '還原' : '標記刪除'}：${event.what.slice(0, 20)}`}
                        title={isDeleted ? '還原' : '標記刪除'}
                        onClick={() => (isDeleted ? void removeOrRestore(event) : setPendingDelete(event))}
                      >
                        <Icon name={isDeleted ? 'restore' : 'trash'} size={18} />
                      </button>
                      )}
                    </div>
                    {event.title !== '' && <p className="plain-text entry-title"><strong>{event.title}</strong></p>}
                    <p className="plain-text entry-what">{event.what}</p>
                    {event.result !== '' && (
                      <p className="plain-text entry-line">
                        <span className="muted">成果　</span>
                        {event.result}
                      </p>
                    )}
                    {event.motivation !== '' && (
                      <p className="plain-text entry-line">
                        <span className="muted">動機　</span>
                        {event.motivation}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </Block>
      {pendingDelete && (
        <ConfirmDialog
          title="確定要標記刪除這筆事件嗎？"
          message={deleteMessage(pendingDelete.event_date, pendingDelete.what)}
          confirmLabel="標記刪除"
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            void removeOrRestore(target);
          }}
        />
      )}
    </>
  );
}
