import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { userMessage } from '../api/errors';
import { isBackdropClick } from '../lib/dialog';
import { checkDisplayName, DISPLAY_NAME_MAX, DISPLAY_NAME_MESSAGES } from '../lib/profile';
import type { Profile, Project } from '../types';

const ROLE_LABELS = { member: '一般成員', admin: '管理者' } as const;
const STATUS_LABELS = { pending: '待核准', approved: '已核准', disabled: '已停用' } as const;

/**
 * 目前登入使用者的資訊：可修改顯示名稱、登出。前端只有顯示名稱、角色與狀態；email 不在前端型別裡。
 * 登出會清除 Supabase 保留的 session（記住登入是保留 session，不是儲存密碼）。
 */
export function UserDialog({
  user,
  projects,
  onClose,
  onSignOut,
  onNameChanged,
}: {
  user: Profile;
  projects: readonly Project[];
  onClose: () => void;
  onSignOut: () => void;
  onNameChanged: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [name, setName] = useState(user.display_name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const unchanged = name.trim() === user.display_name;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || unchanged) return;
    setSaved(false);
    const problem = checkDisplayName(name);
    if (problem) return setError(DISPLAY_NAME_MESSAGES[problem]);
    setBusy(true);
    setError(null);
    try {
      await api.updateDisplayName(name);
      setSaved(true);
      onNameChanged();
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog dialog-small" aria-labelledby={`${id}-title`} onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id={`${id}-title`}>使用者資訊</h2>
      <form onSubmit={(event) => void save(event)} noValidate>
        <p>
          <label htmlFor={`${id}-name`}>顯示名稱</label>
          <input
            id={`${id}-name`}
            className="auth-input"
            type="text"
            maxLength={DISPLAY_NAME_MAX * 2}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
        </p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {saved && <p role="status">已儲存。</p>}
        <div className="button-row">
          <button type="submit" className="button button-primary" disabled={busy || unchanged}>
            {busy ? '儲存中…' : '儲存名稱'}
          </button>
        </div>
      </form>
      <dl className="info-list">
        <dt>角色</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        <dt>帳號狀態</dt>
        <dd>{STATUS_LABELS[user.status]}</dd>
        <dt>所屬 project</dt>
        <dd>{projects.length > 0 ? projects.map((p) => p.name).join('、') : '尚未加入任何 project'}</dd>
      </dl>
      <p className="muted">管理者只管理帳號，不能修改別人的事件。</p>
      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>
          關閉
        </button>
        <button type="button" className="button" onClick={onSignOut}>
          登出
        </button>
      </div>
    </dialog>
  );
}
