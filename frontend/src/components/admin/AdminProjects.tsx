// Project 與成員：建立、封存與還原、刪除 project，加入與移出成員。只有已核准的帳號可以加入。
// 這裡只管「誰在哪個 project」，不碰事件內容。

import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { useAsync } from '../../hooks/useAsync';
import { ConfirmDialog } from '../ConfirmDialog';
import { ErrorState, Skeleton } from '../StateViews';
import { useAdminAction } from './useAdminAction';

export function AdminProjects() {
  const projects = useAsync(() => api.adminListProjects(), []);
  const accounts = useAsync(() => api.adminListAccounts(), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [toAdd, setToAdd] = useState('');
  const [confirming, setConfirming] = useState<'archive' | 'delete' | null>(null);

  const projectId = selected ?? projects.data?.[0]?.id ?? null;
  const members = useAsync(() => (projectId ? api.adminListProjectMembers(projectId) : Promise.resolve([] as string[])), [projectId]);
  const leads = useAsync(() => (projectId ? api.adminListProjectLeads(projectId) : Promise.resolve([] as string[])), [projectId]);
  const refresh = () => {
    projects.reload();
    members.reload();
    leads.reload();
  };
  const { busy, error, run } = useAdminAction(refresh);

  if (projects.status === 'error' || accounts.status === 'error' || members.status === 'error' || leads.status === 'error') {
    const failure = projects.error ?? accounts.error ?? members.error ?? leads.error;
    return <ErrorState message={userMessage(failure)} onRetry={refresh} />;
  }
  if (!projects.data || !accounts.data || !members.data || !leads.data) return <Skeleton />;

  const current = projects.data.find((p) => p.id === projectId) ?? null;
  const byId = new Map(accounts.data.map((a) => [a.id, a]));
  const memberIds = new Set(members.data);
  const leadIds = new Set(leads.data);
  const candidates = accounts.data
    .filter((a) => a.status === 'approved' && !memberIds.has(a.id))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh-Hant'));

  async function create(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (name === '') return;
    const ok = await run(async () => {
      const id = await api.adminCreateProject(name);
      setSelected(id);
    });
    if (ok) setNewName('');
  }

  return (
    <div>
      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
        </div>
      )}
      <form className="tag-add" onSubmit={(event) => void create(event)}>
        <input aria-label="新增 project" placeholder="新 project 名稱" value={newName} maxLength={100} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="button button-primary" disabled={busy || newName.trim() === ''}>
          新增 project
        </button>
      </form>

      {projects.data.length === 0 ? (
        <p className="muted">還沒有任何 project。</p>
      ) : (
        <>
          <p>
            <label htmlFor="admin-project">Project</label>
            <select id="admin-project" className="auth-input" value={projectId ?? ''} onChange={(e) => setSelected(e.target.value)}>
              {projects.data.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.archived ? '（已封存）' : ''}
                </option>
              ))}
            </select>
          </p>
          {current && (
            <div className="project-actions">
              {current.archived ? (
                <>
                  <span className="muted">已封存：不出現在任何人的清單，成員讀不到也寫不進，資料都保留。</span>
                  <button type="button" className="button" disabled={busy} onClick={() => void run(() => api.adminSetProjectArchived(current.id, false))}>
                    還原
                  </button>
                </>
              ) : (
                <button type="button" className="button" disabled={busy} onClick={() => setConfirming('archive')}>
                  封存
                </button>
              )}
              <button type="button" className="button button-danger" disabled={busy} onClick={() => setConfirming('delete')}>
                刪除
              </button>
            </div>
          )}
          <h3>成員（{members.data.length}）</h3>
          <p className="muted">lead 可以把事件指派給這個 project 的其他成員；一個 project 可以有多位。只有管理者能設定。</p>
          {members.data.length === 0 ? (
            <p className="muted">這個 project 還沒有成員。</p>
          ) : (
            <ul className="tag-list">
              {members.data
                .map((id) => ({ id, account: byId.get(id) }))
                .sort((a, b) => (a.account?.display_name ?? '').localeCompare(b.account?.display_name ?? '', 'zh-Hant'))
                .map(({ id, account }) => (
                  <li key={id}>
                    <span className="tag-name plain-text">{account?.display_name ?? '（未知帳號）'}</span>
                    {account && account.status !== 'approved' && <span className="muted">（{account.status === 'pending' ? '待核准' : '已停用'}）</span>}
                    {leadIds.has(id) && <span className="lead-badge">lead</span>}
                    <button
                      type="button"
                      className="button"
                      disabled={busy || !projectId || account?.status !== 'approved'}
                      onClick={() => projectId && void run(() => api.adminSetProjectLead(projectId, id, !leadIds.has(id)))}
                    >
                      {leadIds.has(id) ? '取消 lead' : '設為 lead'}
                    </button>
                    <button
                      type="button"
                      className="button button-danger"
                      disabled={busy || !projectId}
                      onClick={() => projectId && void run(() => api.adminRemoveProjectMember(projectId, id))}
                    >
                      移出
                    </button>
                  </li>
                ))}
            </ul>
          )}
          <form
            className="tag-add"
            onSubmit={(event) => {
              event.preventDefault();
              if (!projectId || toAdd === '') return;
              const id = toAdd;
              void run(() => api.adminAddProjectMember(projectId, id)).then((ok) => ok && setToAdd(''));
            }}
          >
            <select aria-label="加入成員" value={toAdd} onChange={(e) => setToAdd(e.target.value)}>
              <option value="">選擇要加入的帳號</option>
              {candidates.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.display_name}
                </option>
              ))}
            </select>
            <button type="submit" className="button button-primary" disabled={busy || toAdd === ''}>
              加入
            </button>
          </form>
        </>
      )}
      {confirming === 'archive' && current && (
        <ConfirmDialog
          title="封存 project"
          message={`封存「${current.name}」後，它會從所有人的清單消失，成員讀不到也寫不進。事件與其他資料都保留，之後可以在這裡還原。`}
          confirmLabel="封存"
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            void run(() => api.adminSetProjectArchived(current.id, true));
          }}
        />
      )}
      {confirming === 'delete' && current && (
        <ConfirmDialog
          title="刪除 project"
          message={`刪除「${current.name}」會一併移除它的成員關係、固定類別與 tag，無法復原。只有沒有任何事件的 project 能刪除；已有事件的請改用封存。`}
          confirmLabel="刪除"
          danger
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            void run(async () => {
              await api.adminDeleteProject(current.id);
              setSelected(null);
            });
          }}
        />
      )}
    </div>
  );
}
