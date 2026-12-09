// 這個 project 的固定類別：新增、改名、換顏色、調順序、停用與啟用。沒有刪除（已被事件使用的類別不能消失）。
// 每個 project 各有一份，任何成員都能改；真正的權限由資料庫決定（只有該 project 的成員）。

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { userMessage } from '../api/errors';
import { isBackdropClick } from '../lib/dialog';
import type { Category } from '../types';

interface Draft {
  name: string;
  color: string;
  sort_order: string;
}

const DEFAULT_COLOR = '#0e7c86';
const EMPTY_DRAFT: Draft = { name: '', color: DEFAULT_COLOR, sort_order: '0' };

interface CategoryManagerProps {
  projectId: string;
  projectName: string;
  categories: readonly Category[];
  /** 新增、修改、停用、啟用成功後呼叫，讓畫面重新載入。 */
  onChanged: () => void;
  onClose: () => void;
}

export function CategoryManager({ projectId, projectName, categories, onChanged, onClose }: CategoryManagerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);
  const [fresh, setFresh] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (busy) return false;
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

  const toInput = (d: Draft, is_active: boolean) => ({
    name: d.name.trim(),
    color: d.color,
    sort_order: Number.parseInt(d.sort_order, 10) || 0,
    is_active,
  });

  async function create(event: FormEvent) {
    event.preventDefault();
    if (fresh.name.trim() === '') return;
    if (await run(() => api.createCategory(projectId, toInput(fresh, true)))) setFresh(EMPTY_DRAFT);
  }

  async function save(category: Category, event: FormEvent) {
    event.preventDefault();
    if (!editing || editing.draft.name.trim() === '') return;
    const { name, color, sort_order } = toInput(editing.draft, category.is_active);
    if (await run(() => api.updateCategory(category.id, { name, color, sort_order }))) setEditing(null);
  }

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="categories-title" onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id="categories-title">管理固定類別</h2>
      <p className="muted">
        「{projectName}」有自己的一組固定類別，這個 project 的成員都可以新增、改名、停用；改動不影響其他 project。事件表單也可以直接輸入自己的類別。
      </p>

      <form className="tag-add" onSubmit={(event) => void create(event)}>
        <label className="field-inline field-grow">
          <span>名稱</span>
          <input placeholder="新類別名稱" value={fresh.name} maxLength={50} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
        </label>
        <label className="field-inline" title="事件在時間軸與列表上的標記顏色">
          <span>標記顏色</span>
          <input type="color" value={fresh.color} onChange={(e) => setFresh({ ...fresh, color: e.target.value })} />
        </label>
        <label className="field-inline" title="選單中的排列順序，數字小的排前面">
          <span>排序（小的在前）</span>
          <input type="number" className="narrow-number" value={fresh.sort_order} onChange={(e) => setFresh({ ...fresh, sort_order: e.target.value })} />
        </label>
        <button type="submit" className="button button-primary" disabled={busy || fresh.name.trim() === ''}>
          新增類別
        </button>
      </form>
      <p className="muted">順序小的排前面。已被事件使用的類別不能刪除，只能停用（停用後新事件選不到，舊事件照常顯示）。</p>

      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
        </div>
      )}

      {categories.length === 0 ? (
        <p className="muted">這個 project 還沒有固定類別。</p>
      ) : (
        <ul className="tag-list">
          {categories.map((category) =>
            editing?.id === category.id ? (
              <li key={category.id}>
                <form className="tag-edit" onSubmit={(event) => void save(category, event)}>
                  <label className="field-inline field-grow">
                    <span>名稱</span>
                    <input value={editing.draft.name} maxLength={50} autoFocus onChange={(e) => setEditing({ id: category.id, draft: { ...editing.draft, name: e.target.value } })} />
                  </label>
                  <label className="field-inline">
                    <span>標記顏色</span>
                    <input type="color" value={editing.draft.color} onChange={(e) => setEditing({ id: category.id, draft: { ...editing.draft, color: e.target.value } })} />
                  </label>
                  <label className="field-inline">
                    <span>排序（小的在前）</span>
                    <input type="number" className="narrow-number" value={editing.draft.sort_order} onChange={(e) => setEditing({ id: category.id, draft: { ...editing.draft, sort_order: e.target.value } })} />
                  </label>
                  <button type="submit" className="button button-primary" disabled={busy}>
                    儲存
                  </button>
                  <button type="button" className="button" onClick={() => setEditing(null)}>
                    取消
                  </button>
                </form>
              </li>
            ) : (
              <li key={category.id}>
                <span className="color-dot" style={{ background: category.color }} aria-hidden="true" />
                <span className="tag-name plain-text">{category.name}</span>
                <span className="muted">順序 {category.sort_order}{category.is_active ? '' : '・已停用'}</span>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => setEditing({ id: category.id, draft: { name: category.name, color: category.color, sort_order: String(category.sort_order) } })}
                >
                  編輯
                </button>
                <button
                  type="button"
                  className={category.is_active ? 'button button-danger' : 'button'}
                  disabled={busy}
                  onClick={() => void run(() => api.updateCategory(category.id, { is_active: !category.is_active }))}
                >
                  {category.is_active ? '停用' : '啟用'}
                </button>
              </li>
            ),
          )}
        </ul>
      )}

      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>
          關閉
        </button>
      </div>
    </dialog>
  );
}
