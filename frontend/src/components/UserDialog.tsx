import { useEffect, useRef } from 'react';
import { isBackdropClick } from '../lib/dialog';
import type { Profile, Project } from '../types';

const ROLE_LABELS = { member: '一般成員', admin: '管理者' } as const;
const STATUS_LABELS = { pending: '待核准', approved: '已核准', disabled: '已停用' } as const;

/** 目前登入使用者的資訊。前端只有顯示名稱、角色與狀態；email 不在前端型別裡。 */
export function UserDialog({
  user,
  projects,
  onClose,
}: {
  user: Profile;
  projects: readonly Project[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} className="dialog dialog-small" aria-labelledby="user-title" onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id="user-title">使用者資訊</h2>
      <dl className="info-list">
        <dt>顯示名稱</dt>
        <dd>{user.display_name}</dd>
        <dt>角色</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        <dt>帳號狀態</dt>
        <dd>{STATUS_LABELS[user.status]}</dd>
        <dt>所屬 project</dt>
        <dd>{projects.length > 0 ? projects.map((p) => p.name).join('、') : '尚未加入任何 project'}</dd>
      </dl>
      <p className="muted">管理者只管理帳號，不能修改別人的事件。</p>
      <div className="button-row">
        <button type="button" className="button" onClick={onClose} autoFocus>
          關閉
        </button>
      </div>
    </dialog>
  );
}
