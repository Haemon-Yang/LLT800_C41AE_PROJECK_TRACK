// 登入狀態的入口：沒有 session 顯示登入／註冊；有 session 先確認帳號狀態，
// 已核准才進主畫面，待核准與已停用各顯示專屬提示頁。
// 開發用工具（src/dev/）只在 npm run dev 載入，正式建置不含。

import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api } from './api';
import { userMessage } from './api/errors';
import { App } from './App';
import type { Client } from './api/client';
import { AccountStatusPage } from './components/AccountStatusPage';
import { AuthPage } from './components/AuthPage';
import { ErrorState, Skeleton } from './components/StateViews';
import { useAsync } from './hooks/useAsync';

export function Root({ client }: { client: Client }) {
  // undefined：還在確認；null：沒有登入。
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void client.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  if (session === undefined) {
    return (
      <main>
        <p role="status">載入中…</p>
      </main>
    );
  }
  if (session === null) return <AuthPage client={client} />;
  // 換使用者時整個閘門重新建立，避免上一個人的畫面狀態殘留。
  return <AccountGate key={session.user.id} client={client} />;
}

function AccountGate({ client }: { client: Client }) {
  const status = useAsync(() => api.getAccountStatus(), []);
  const signOut = () => void client.auth.signOut({ scope: 'local' });

  if (status.status === 'loading' && status.data === null) {
    return (
      <main>
        <Skeleton />
      </main>
    );
  }
  if (status.status === 'error' || status.data === null) {
    return (
      <main>
        <ErrorState message={userMessage(status.error)} onRetry={status.reload} />
        <p>
          <button type="button" className="button" onClick={signOut}>
            登出
          </button>
        </p>
      </main>
    );
  }
  if (status.data === 'approved') {
    return <App onSignOut={signOut} />;
  }
  return (
    <AccountStatusPage
      kind={status.data}
      onRecheck={async () => status.reload()}
      onSignOut={signOut}
    />
  );
}
