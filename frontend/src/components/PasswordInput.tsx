// 密碼輸入框，附眼睛圖示按鈕切換顯示／隱藏：圖示表示目前狀態（密碼看得到＝睜眼，被隱藏＝斜線）。預設隱藏；顯示狀態只存在這個元件的記憶體裡。

import { useState } from 'react';

export function PasswordInput({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <input
        id={id}
        className="auth-input"
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? '隱藏密碼' : '顯示密碼'}
        title={visible ? '隱藏密碼' : '顯示密碼'}
        aria-pressed={visible}
        onClick={() => setVisible(!visible)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {!visible && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}
