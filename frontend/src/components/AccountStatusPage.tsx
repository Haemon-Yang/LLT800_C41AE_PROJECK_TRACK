// 待核准與已停用的專屬提示頁。資料庫端本來就什麼都不給，這裡只是讓人知道原因，不是安全邊界。

import { useState } from 'react';

type Kind = 'pending' | 'disabled';

const TEXT: Record<Kind, { title: string; body: string }> = {
  pending: {
    title: '帳號等待核准',
    body: '你的帳號已建立，正在等待管理者核准。核准後即可使用，請稍後再回來。',
  },
  disabled: {
    title: '帳號目前無法使用',
    body: '這個帳號目前無法使用。如有疑問，請聯絡管理者。',
  },
};

export function AccountStatusPage({
  kind,
  onRecheck,
  onSignOut,
}: {
  kind: Kind;
  onRecheck: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const text = TEXT[kind];
  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="account-status-title">
        <h1 id="account-status-title">{text.title}</h1>
        <p role="status">{text.body}</p>
        <div className="button-row">
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onRecheck().finally(() => setBusy(false));
            }}
          >
            {busy ? '確認中…' : '重新確認'}
          </button>
          <button type="button" className="button" onClick={onSignOut}>
            登出
          </button>
        </div>
      </section>
    </main>
  );
}
