// 固定類別：新增、改名、換顏色、調順序、停用與啟用。沒有刪除（已被事件使用的類別不能消失）。

import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { useAsync } from '../../hooks/useAsync';
import type { Category } from '../../types';
import { ErrorState, Skeleton } from '../StateViews';
import { useAdminAction } from './useAdminAction';

interface Draft {
  name: string;
  color: string;
  sort_order: string;
}

const DEFAULT_COLOR = '#0e7c86';

export function AdminCategories() {
  const load = useAsync(() => api.listCategories(), []);
  const { busy, error, run } = useAdminAction(load.reload);
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);
  const [fresh, setFresh] = useState<Draft>({ name: '', color: DEFAULT_COLOR, sort_order: '0' });

  if (load.status === 'error') return <ErrorState message={userMessage(load.error)} onRetry={load.reload} />;
  if (!load.data) return <Skeleton />;

  const toInput = (d: Draft, is_active: boolean) => ({
    name: d.name.trim(),
    color: d.color,
    sort_order: Number.parseInt(d.sort_order, 10) || 0,
    is_active,
  });

  async function create(event: FormEvent) {
    event.preventDefault();
    if (fresh.name.trim() === '') return;
    const ok = await run(() => api.adminCreateCategory(toInput(fresh, true)));
    if (ok) setFresh({ name: '', color: DEFAULT_COLOR, sort_order: '0' });
  }

  async function save(category: Category, event: FormEvent) {
    event.preventDefault();
    if (!editing || editing.draft.name.trim() === '') return;
    const { name, color, sort_order } = toInput(editing.draft, category.is_active);
    const ok = await run(() => api.adminUpdateCategory(category.id, { name, color, sort_order }));
    if (ok) setEditing(null);
  }

  return (
    <div>
      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
        </div>
      )}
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

      <ul className="tag-list">
        {load.data.map((category) =>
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
              <button type="button" className={category.is_active ? 'button button-danger' : 'button'} disabled={busy} onClick={() => void run(() => api.adminUpdateCategory(category.id, { is_active: !category.is_active }))}>
                {category.is_active ? '停用' : '啟用'}
              </button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
