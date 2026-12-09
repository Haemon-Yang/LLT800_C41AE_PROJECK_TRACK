// 帳號：待核准優先；核准、停用、啟用、改角色。畫面只隱藏做不到的按鈕，能不能做由資料庫決定。
// email 只有管理者看得到（資料庫 RLS），這裡是唯一顯示 email 的地方。

import { useMemo, useState } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { formatDateTime } from '../../lib/format';
import { accountActions, ROLE_LABELS, sortAccounts, STATUS_LABELS } from '../../lib/admin';
import type { AdminAccount, Role } from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { ErrorState, Skeleton } from '../StateViews';
import { useAsync } from '../../hooks/useAsync';
import { CreateAccountDialog } from './CreateAccountDialog';
import { ResetPasswordDialog } from './ResetPasswordDialog';
import { useAdminAction } from './useAdminAction';

type Pending =
  | { kind: 'disable'; account: AdminAccount }
  | { kind: 'remove'; account: AdminAccount }
  | { kind: 'role'; account: AdminAccount; to: Role }
  | null;

export function AdminAccounts({ meId }: { meId: string }) {
  const load = useAsync(() => api.adminListAccounts(), []);
  const { busy, error, run } = useAdminAction(load.reload);
  const [pending, setPending] = useState<Pending>(null);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<AdminAccount | null>(null);
  const accounts = useMemo(() => sortAccounts((load.data ?? []).filter((a) => a.removed_at === null)), [load.data]);
  // 已移除的帳號不在上面的清單，另外記錄在本頁下方，新的在前。
  const removed = useMemo(
    () => (load.data ?? []).filter((a) => a.removed_at !== null).sort((a, b) => (b.removed_at ?? '').localeCompare(a.removed_at ?? '')),
    [load.data],
  );

  if (load.status === 'error') return <ErrorState message={userMessage(load.error)} onRetry={load.reload} />;
  if (!load.data) return <Skeleton />;

  const waiting = accounts.filter((a) => a.status === 'pending').length;

  return (
    <div>
      <div className="admin-toolbar">
        <button type="button" className="button button-primary" onClick={() => setCreating(true)}>
          建立帳號
        </button>
      </div>
      {waiting > 0 && (
        <div className="notice notice-warn" role="status">
          <p>有 {waiting} 個帳號等待核准。核准前請確認申請人的身分。</p>
        </div>
      )}
      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
        </div>
      )}
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">顯示名稱</th>
            <th scope="col">Email</th>
            <th scope="col">角色</th>
            <th scope="col">狀態</th>
            <th scope="col">動作</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => {
            const actions = accountActions(meId, account, accounts);
            return (
              <tr key={account.id}>
                <td className="plain-text">
                  {account.display_name}
                  {account.id === meId && <span className="muted">（你）</span>}
                </td>
                <td className="plain-text">{account.email}</td>
                <td>{ROLE_LABELS[account.role]}</td>
                <td>
                  <span className={`status-badge status-${account.status}`}>{STATUS_LABELS[account.status]}</span>
                </td>
                <td>
                  <div className="admin-actions">
                  {actions.approve && (
                    <button type="button" className="button button-primary" disabled={busy} onClick={() => void run(() => api.adminSetAccountStatus(account.id, 'approved'))}>
                      核准
                    </button>
                  )}
                  {actions.enable && (
                    <button type="button" className="button" disabled={busy} onClick={() => void run(() => api.adminSetAccountStatus(account.id, 'approved'))}>
                      啟用
                    </button>
                  )}
                  {actions.changeRoleTo && (
                    <button type="button" className="button" disabled={busy} onClick={() => setPending({ kind: 'role', account, to: actions.changeRoleTo as Role })}>
                      改為{ROLE_LABELS[actions.changeRoleTo]}
                    </button>
                  )}
                  {account.id !== meId && (
                    <button type="button" className="button" disabled={busy} onClick={() => setResetting(account)}>
                      重設密碼
                    </button>
                  )}
                  {actions.remove && (
                    <button type="button" className="button button-danger" disabled={busy} onClick={() => setPending({ kind: 'remove', account })}>
                      移除
                    </button>
                  )}
                  {actions.disable && (
                    <button type="button" className="button button-danger" disabled={busy} onClick={() => setPending({ kind: 'disable', account })}>
                      {account.status === 'pending' ? '拒絕' : '停用'}
                    </button>
                  )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="admin-removed" aria-label="已移除的帳號">
        <h3>已移除的帳號</h3>
        {removed.length === 0 ? (
          <p className="muted">還沒有移除過帳號。</p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">顯示名稱</th>
                <th scope="col">角色</th>
                <th scope="col">移除時間</th>
              </tr>
            </thead>
            <tbody>
              {removed.map((account) => (
                <tr key={account.id}>
                  <td className="plain-text">{account.display_name}</td>
                  <td>{ROLE_LABELS[account.role]}</td>
                  <td>{account.removed_at ? formatDateTime(account.removed_at) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted">移除後 email 與登入身分已刪除；他的事件、修改歷史與稽核紀錄仍保留。</p>
      </section>

      {resetting && <ResetPasswordDialog account={resetting} onClose={() => setResetting(null)} onDone={load.reload} />}
      {creating && <CreateAccountDialog onClose={() => setCreating(false)} onCreated={load.reload} />}
      {pending?.kind === 'disable' && (
        <ConfirmDialog
          title={pending.account.status === 'pending' ? '拒絕帳號' : '停用帳號'}
          message={`「${pending.account.display_name}」會立刻無法讀取或寫入任何資料。之後可以再啟用。`}
          confirmLabel={pending.account.status === 'pending' ? '拒絕' : '停用'}
          danger
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const target = pending.account;
            setPending(null);
            void run(() => api.adminSetAccountStatus(target.id, 'disabled'));
          }}
        />
      )}
      {pending?.kind === 'remove' && (
        <ConfirmDialog
          title="移除帳號"
          message={`「${pending.account.display_name}」的登入身分會被永久刪除，email 清除，並移出所有 project，無法還原。他做過的事件、修改歷史與稽核紀錄都會保留，名字仍會顯示在事件上。`}
          confirmLabel="移除"
          danger
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const target = pending.account;
            setPending(null);
            void run(() => api.adminRemoveAccount(target.id));
          }}
        />
      )}
      {pending?.kind === 'role' && (
        <ConfirmDialog
          title="變更角色"
          message={`要把「${pending.account.display_name}」改為${ROLE_LABELS[pending.to]}嗎？管理者只管理帳號，不能修改別人的事件。`}
          confirmLabel="變更"
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const { account, to } = pending;
            setPending(null);
            void run(() => api.adminSetRole(account.id, to));
          }}
        />
      )}
    </div>
  );
}
