// 稽核紀錄：最近的操作，新的在前。把 id 換成名稱；資料庫本來就不記事件內文與 email。

import { useMemo } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { useAsync } from '../../hooks/useAsync';
import { describeAudit, type AuditNames } from '../../lib/admin';
import { ErrorState, Skeleton } from '../StateViews';

const LIMIT = 200;

export function AdminAudit() {
  const load = useAsync(async () => {
    const [entries, accounts, projects, categories] = await Promise.all([
      api.adminListAudit(LIMIT),
      api.adminListAccounts(),
      api.adminListProjects(),
      api.listCategories(),
    ]);
    return { entries, accounts, projects, categories };
  }, []);

  const names = useMemo<AuditNames | null>(() => {
    if (!load.data) return null;
    return {
      profile: new Map(load.data.accounts.map((a) => [a.id, a.display_name])),
      project: new Map(load.data.projects.map((p) => [p.id, p.name])),
      category: new Map(load.data.categories.map((c) => [c.id, c.name])),
    };
  }, [load.data]);

  if (load.status === 'error') return <ErrorState message={userMessage(load.error)} onRetry={load.reload} />;
  if (!load.data || !names) return <Skeleton />;

  return (
    <div>
      <p className="muted">最近 {LIMIT} 筆。事件只記「誰在何時做了什麼」，內容與 email 不會出現在這裡。</p>
      <button type="button" className="button" onClick={load.reload} disabled={load.status === 'loading'}>
        重新整理
      </button>
      {load.data.entries.length === 0 ? (
        <p className="muted">還沒有紀錄。</p>
      ) : (
        <ul className="audit-list">
          {load.data.entries.map((entry) => (
            <li key={entry.id}>
              <time dateTime={entry.occurred_at}>{new Date(entry.occurred_at).toLocaleString('zh-TW', { hour12: false })}</time>
              <span className="plain-text">{describeAudit(entry, names)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
