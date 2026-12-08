// 登入畫面（未登入時顯示）。直接呼叫 Supabase Auth，不經過 api 模組（api 只處理資料）。
// - 沒有自助註冊：帳號由管理者在畫面上建立。畫面不提供註冊入口，Supabase 後台也關閉公開註冊。
// - 失敗訊息一律通用文字，不區分帳號不存在或密碼錯誤，不提網域或密碼規則。
// - 密碼只存在輸入框的記憶體裡，不寫入任何儲存空間、console 或網址。
// - 「記住登入」是 Supabase 保留 session（見 api/client.ts），不是儲存密碼。

import { useId, useState, type FormEvent } from 'react';
import type { Client } from '../api/client';
import { AUTH_MESSAGES, validateSignIn } from '../lib/auth';

export function AuthPage({ client }: { client: Client }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (validateSignIn(email, password)) return setError(AUTH_MESSAGES.required);
    setBusy(true);
    const { error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    // 成功時 Root 會收到登入狀態變化。
    if (failure) setError(AUTH_MESSAGES.signInFailed);
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`}>登入</h1>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <p>
            <label htmlFor={`${id}-email`}>Email</label>
            <input
              id={`${id}-email`}
              className="auth-input"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </p>
          <p>
            <label htmlFor={`${id}-password`}>密碼</label>
            <input
              id={`${id}-password`}
              className="auth-input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </p>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? '處理中…' : '登入'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
