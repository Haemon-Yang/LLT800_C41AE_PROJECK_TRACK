// 登入與註冊畫面（未登入時顯示）。直接呼叫 Supabase Auth，不經過 api 模組（api 只處理資料）。
// - 失敗訊息一律通用文字，不區分帳號不存在或密碼錯誤，不提網域或密碼規則。
// - 密碼只存在輸入框的記憶體裡，不寫入任何儲存空間、console 或網址。
// - 「記住登入」是 Supabase 保留 session（見 api/client.ts），不是儲存密碼。

import { useId, useState, type FormEvent } from 'react';
import type { Client } from '../api/client';
import { AUTH_MESSAGES, validateSignIn, validateSignUp } from '../lib/auth';

type Mode = 'signin' | 'signup' | 'sent';

export function AuthPage({ client }: { client: Client }) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setPassword('');
    setConfirm('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (mode === 'signin') {
      if (validateSignIn(email, password)) return setError(AUTH_MESSAGES.required);
      setBusy(true);
      const { error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
      setBusy(false);
      // 成功時 Root 會收到登入狀態變化。
      if (failure) setError(AUTH_MESSAGES.signInFailed);
      return;
    }
    const problem = validateSignUp(email, password, confirm);
    if (problem) return setError(AUTH_MESSAGES[problem]);
    setBusy(true);
    const { error: failure } = await client.auth.signUp({ email: email.trim(), password });
    setBusy(false);
    if (failure) return setError(AUTH_MESSAGES.signUpFailed);
    setPassword('');
    setConfirm('');
    setMode('sent');
  }

  if (mode === 'sent') {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-labelledby={`${id}-title`}>
          <h1 id={`${id}-title`}>請查看信箱</h1>
          <p>已送出註冊。請到信箱開啟驗證信並點選連結，完成後回到這裡登入。</p>
          <p>登入後帳號會先處於「待核准」狀態，管理者核准後才能使用。</p>
          <button type="button" className="button button-primary" onClick={() => switchMode('signin')}>
            前往登入
          </button>
        </section>
      </main>
    );
  }

  const signUp = mode === 'signup';
  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`}>{signUp ? '註冊' : '登入'}</h1>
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
              autoComplete={signUp ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </p>
          {signUp && (
            <p>
              <label htmlFor={`${id}-confirm`}>再輸入一次密碼</label>
              <input
                id={`${id}-confirm`}
                className="auth-input"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </p>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? '處理中…' : signUp ? '註冊' : '登入'}
            </button>
            <button type="button" className="button" onClick={() => switchMode(signUp ? 'signin' : 'signup')}>
              {signUp ? '已有帳號，回到登入' : '建立帳號'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
