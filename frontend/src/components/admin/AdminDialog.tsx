// 管理者專用的帳號管理視窗。只有管理者在設定視窗看得到入口（畫面隱藏），
// 資料庫另外強制：非管理者呼叫 admin_* 函式或讀 audit_log 都會被拒絕。
// 這裡沒有任何修改或查看別人事件內文的功能。

import { useEffect, useRef, useState } from 'react';
import { isBackdropClick } from '../../lib/dialog';
import { AdminAccounts } from './AdminAccounts';
import { AdminAudit } from './AdminAudit';
import { AdminCategories } from './AdminCategories';
import { AdminProjects } from './AdminProjects';

type TabId = 'accounts' | 'projects' | 'categories' | 'audit';

const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'accounts', label: '帳號' },
  { id: 'projects', label: 'Project 與成員' },
  { id: 'categories', label: '固定類別' },
  { id: 'audit', label: '稽核紀錄' },
];

export function AdminDialog({ meId, onClose }: { meId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<TabId>('accounts');
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} className="dialog dialog-admin" aria-labelledby="admin-title" onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id="admin-title">帳號管理</h2>
      <p className="muted">管理者只管理帳號、project 與固定類別，不能修改別人的事件。</p>
      <div className="tab-list" role="tablist" aria-label="帳號管理">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`admin-tab-${t.id}`} aria-selected={t.id === tab} aria-controls="admin-panel" className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`} className="tab-panel">
        {tab === 'accounts' && <AdminAccounts meId={meId} />}
        {tab === 'projects' && <AdminProjects />}
        {tab === 'categories' && <AdminCategories />}
        {tab === 'audit' && <AdminAudit />}
      </div>
      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>
          關閉
        </button>
      </div>
    </dialog>
  );
}
