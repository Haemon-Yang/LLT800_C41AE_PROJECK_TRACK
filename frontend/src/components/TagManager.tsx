import { useEffect, useRef, useState } from 'react';
import { userMessage } from '../api/errors';
import { api } from '../api';
import { isBackdropClick } from '../lib/dialog';
import type { Tag } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface TagManagerProps {
  projectId: string;
  projectName: string;
  tags: readonly Tag[];
  /** tag id → 目前載入範圍內使用它的事件數（只是參考，不是全部）。 */
  usage: ReadonlyMap<string, number>;
  /** 新增、改名、刪除成功後呼叫，讓畫面重新載入。 */
  onChanged: () => void;
  onClose: () => void;
}

/** 管理這個 project 共用的 tag。任何成員都可以新增、改名、刪除；真正的權限由資料庫決定。 */
export function TagManager({ projectId, projectName, tags, usage, onChanged, onClose }: TagManagerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Tag | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (caught) {
      setError(userMessage(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (newName.trim() === '') return;
    if (await run(() => api.createTag(projectId, newName))) setNewName('');
  }

  async function saveRename(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    if (await run(() => api.renameTag(editing.id, editing.name))) setEditing(null);
  }

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="tags-title" onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id="tags-title">管理 tag</h2>
      <p className="muted">
        「{projectName}」的成員共用同一組 tag，任何成員都可以新增、改名、刪除。在事件表單的 tag 欄輸入或點選，就能替自己的事件加上 tag。
      </p>

      <form className="tag-add" onSubmit={add}>
        <input aria-label="新增 tag" placeholder="新 tag 名稱" value={newName} maxLength={30} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="button button-primary" disabled={busy || newName.trim() === ''}>
          新增
        </button>
      </form>

      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
        </div>
      )}

      {tags.length === 0 ? (
        <p className="muted">這個 project 還沒有 tag。</p>
      ) : (
        <ul className="tag-list">
          {tags.map((tag) => (
            <li key={tag.id}>
              {editing?.id === tag.id ? (
                <form className="tag-edit" onSubmit={saveRename}>
                  <input
                    aria-label={`改名：${tag.name}`}
                    value={editing.name}
                    maxLength={30}
                    autoFocus
                    onChange={(e) => setEditing({ id: tag.id, name: e.target.value })}
                  />
                  <button type="submit" className="button button-primary" disabled={busy}>
                    儲存
                  </button>
                  <button type="button" className="button" onClick={() => setEditing(null)}>
                    取消
                  </button>
                </form>
              ) : (
                <>
                  <span className="tag-name plain-text">{tag.name}</span>
                  <span className="muted">目前範圍 {usage.get(tag.id) ?? 0} 筆事件</span>
                  <button type="button" className="button" disabled={busy} onClick={() => setEditing({ id: tag.id, name: tag.name })}>
                    改名
                  </button>
                  <button type="button" className="button button-danger" disabled={busy} onClick={() => setRemoving(tag)}>
                    刪除
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>
          關閉
        </button>
      </div>

      {removing && (
        <ConfirmDialog
          title="刪除 tag"
          message={`刪除「${removing.name}」會從這個 project 所有事件移除這個 tag（包含別人的事件），無法復原。事件本身與修改紀錄不會改變。`}
          confirmLabel="刪除"
          danger
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const target = removing;
            setRemoving(null);
            void run(() => api.deleteTag(target.id));
          }}
        />
      )}
    </dialog>
  );
}
