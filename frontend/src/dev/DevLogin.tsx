// 僅開發用的臨時登入：email 加密碼，直接呼叫 Supabase。正式建置不含。
// 階段 3 會被正式的登入畫面取代。帳號請在測試用 Supabase 專案的後台自己建立，這裡不提供註冊。
// 密碼只存在輸入框的記憶體裡，不寫入任何儲存空間或 console。

import { useId, useState, type FormEvent } from 'react';
import type { Client } from '../api/client';

export default function DevLogin({ client }: { client: Client }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    const { error } = await client.auth.signInWithPassword({ email, password });
    setBusy(false);
    // 失敗訊息一律通用文字，不區分帳號不存在或密碼錯誤。成功時 Root 會收到登入狀態變化。
    if (error) setFailed(true);
  }

  return (
    <main>
      <div className="dev-toolbar" role="region" aria-label="開發用登入">
        <strong>僅開發用</strong>
        <span>臨時登入，階段 3 會被正式登入取代</span>
      </div>
      <h1>登入</h1>
      <form onSubmit={(event) => void submit(event)}>
        <p>
          <label htmlFor={`${id}-email`}>Email</label>
          <br />
          <input id={`${id}-email`} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </p>
        <p>
          <label htmlFor={`${id}-password`}>密碼</label>
          <br />
          <input
            id={`${id}-password`}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </p>
        {failed && (
          <p className="field-error" role="alert">
            登入失敗，請確認輸入的資料。
          </p>
        )}
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? '登入中…' : '登入'}
        </button>
      </form>
    </main>
  );
}
