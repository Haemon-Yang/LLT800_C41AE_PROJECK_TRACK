// 登入狀態的入口：有 session 就顯示 App，沒有就顯示登入。
// 正式的登入、註冊、驗證、忘記密碼畫面在階段 3。階段 2 只有「僅開發用」的臨時登入，正式建置不含。

import { Suspense, lazy, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { App } from './App';
import type { Client } from './api/client';

// import.meta.env.DEV 在正式建置會被替換成 false，這一行與 src/dev/ 整段不會進入產出檔。
const DevLogin = import.meta.env.DEV ? lazy(() => import('./dev/DevLogin')) : null;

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
  if (session === null) {
    if (DevLogin) {
      return (
        <Suspense fallback={null}>
          <DevLogin client={client} />
        </Suspense>
      );
    }
    return (
      <main>
        <h1>尚未登入</h1>
        <p>登入功能尚未開放。</p>
      </main>
    );
  }
  // 換使用者時整個 App 重新建立，避免上一個人的畫面狀態殘留。
  return <App key={session.user.id} onDevSignOut={import.meta.env.DEV ? () => void client.auth.signOut() : null} />;
}
