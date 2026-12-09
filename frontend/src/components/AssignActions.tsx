import { useState } from 'react';
import { api } from '../api';
import { ApiError, userMessage } from '../api/errors';
import { BASIC_STATUSES, eventAccess, type Assignment } from '../lib/assignments';
import type { BasicStatus, Member } from '../types';
import { Icon } from './Icon';

interface ActionError {
  message: string;
  conflict: boolean;
}

function toActionError(error: unknown): ActionError {
  return { message: userMessage(error), conflict: error instanceof ApiError && error.code === 'version_conflict' };
}

/** 三個 Basic 狀態的選擇。被指派人預設只能改這個；實際限制在資料庫。 */
export function BasicStatusPicker({
  value,
  disabled,
  onPick,
}: {
  value: BasicStatus;
  disabled?: boolean;
  onPick: (status: BasicStatus) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label="Basic 狀態">
      {BASIC_STATUSES.map((s) => (
        <button
          key={s.id}
          type="button"
          className={s.id === value ? 'segmented-option segmented-option-on' : 'segmented-option'}
          aria-pressed={s.id === value}
          disabled={disabled}
          onClick={() => s.id !== value && onPick(s.id)}
        >
          <Icon name={s.icon} size={14} />
          {s.label}
        </button>
      ))}
    </div>
  );
}

interface AssignActionsProps {
  item: Assignment;
  meId: string;
  users: readonly Member[];
  /** 資料有變動，需要重新載入。 */
  onChanged: () => void;
  onOpenEvent: (id: string, mode: 'view' | 'edit') => void;
}

/** 指派詳細裡的操作：依身分顯示改 Basic、改派、全權交付、編輯。沒有權限的按鈕不顯示；真正的限制在資料庫。 */
export function AssignActions({ item, meId, users, onChanged, onOpenEvent }: AssignActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [newAssignee, setNewAssignee] = useState('');
  const revision = item.revision;
  if (revision === undefined) return null;
  const access = eventAccess({ user_id: item.assigner_id, assignee_id: item.assignee_id, full_control: item.full_control }, meId);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setNewAssignee('');
      onChanged();
    } catch (caught) {
      setError(toActionError(caught));
    } finally {
      setBusy(false);
    }
  }

  const candidates = users.filter((u) => u.id !== item.assigner_id && u.id !== item.assignee_id && u.is_removed !== true);

  return (
    <section className="assign-actions" aria-label="操作">
      {access.basic && (
        <div className="assign-action-row">
          <span className="assign-action-label">
            <Icon name="progress" size={15} />
            改 Basic 狀態
          </span>
          <BasicStatusPicker value={item.status_basic} disabled={busy} onPick={(s) => run(() => api.setBasicStatus(item.id, revision, s))} />
        </div>
      )}

      {access.manage && (
        <>
          <div className="assign-action-row">
            <span className="assign-action-label">
              <Icon name="assign" size={15} />
              改派給
            </span>
            <select aria-label="改派給" value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)} disabled={busy}>
              <option value="">選擇成員…</option>
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button"
              disabled={busy || newAssignee === ''}
              onClick={() => run(() => api.reassignEvent(item.id, revision, newAssignee))}
            >
              改派
            </button>
          </div>
          <p className="muted assign-action-hint">改派會重新記錄指派日，並收回全權交付。</p>
          <div className="assign-action-row">
            <span className="assign-action-label">
              <Icon name={item.full_control ? 'unlock' : 'lock'} size={15} />
              全權交付
            </span>
            <button type="button" className="button" disabled={busy} onClick={() => run(() => api.setEventFullControl(item.id, revision, !item.full_control))}>
              {item.full_control ? '收回全權交付' : '全權交付給被指派人'}
            </button>
          </div>
          <p className="muted assign-action-hint">
            {item.full_control ? '被指派人現在可以修改內容、日期與 Agile 狀態。' : '全權交付後，被指派人可以修改內容、日期與 Agile 狀態；刪除與改派仍只有你能做。'}
          </p>
        </>
      )}

      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error.message}</p>
          {error.conflict && (
            <button type="button" className="button" onClick={onChanged}>
              <Icon name="refresh" size={16} />
              重新載入
            </button>
          )}
        </div>
      )}

      <div className="button-row">
        {access.content && (
          <button type="button" className="button button-primary" onClick={() => onOpenEvent(item.id, 'edit')}>
            <Icon name="edit" size={16} />
            編輯內容
          </button>
        )}
        <button type="button" className="button" onClick={() => onOpenEvent(item.id, 'view')}>
          <Icon name="detail" size={16} />
          完整詳細與歷史
        </button>
      </div>
    </section>
  );
}
