// 管理者替使用者重設密碼（沒有寄信，忘記密碼由管理者處理）。重設由伺服器端函式代為執行，權限由資料庫強制。
// 新密碼有兩種方式：隨機產生（只在成功後顯示一次）、自行輸入（伺服器不回傳、畫面不再顯示）。
// 密碼只放在這個元件的記憶體裡，不寫入 localStorage、網址、console，視窗關閉就消失。
// 顯示隨機密碼時不能用 Esc 或點背景關閉，避免還沒記下就消失。
// 限制：對方已登入的裝置不會被立刻登出（Supabase 管理者拿不到對方的 token）；要立刻切斷請先「停用」帳號。

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { PasswordInput } from '../PasswordInput';
import { isBackdropClick } from '../../lib/dialog';
import type { AdminAccount, PasswordReset } from '../../types';

type PasswordMode = 'random' | 'custom';

export function ResetPasswordDialog({ account, onClose, onDone }: { account: AdminAccount; onClose: () => void; onDone: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [mode, setMode] = useState<PasswordMode>('random');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PasswordReset | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (mode === 'custom') {
      if (password === '') return setError('請輸入密碼。');
      if (password !== confirm) return setError('兩次輸入的密碼不一致。');
    }
    setBusy(true);
    setError(null);
    try {
      const done = await api.adminResetPassword(account.id, mode === 'custom' ? password : null);
      setPassword('');
      setConfirm('');
      setResult(done);
      onDone();
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const shownPassword = result?.password ?? null;
  const locked = shownPassword !== null;
  return (
    <dialog
      ref={ref}
      className="dialog dialog-form"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onCancel={(event) => locked && event.preventDefault()}
      onClick={(event) => !locked && isBackdropClick(event) && onClose()}
    >
      <h2 id={`${id}-title`}>{result ? '密碼已重設' : '重設密碼'}</h2>
      {result ? (
        <div>
          <dl className="info-list">
            <dt>帳號</dt>
            <dd className="plain-text">{account.email}</dd>
            {shownPassword !== null && (
              <>
                <dt>新密碼</dt>
                <dd>
                  <code className="plain-text" data-testid="new-password">
                    {shownPassword}
                  </code>
                </dd>
              </>
            )}
          </dl>
          {shownPassword !== null ? (
            <p className="plain-text">請把新密碼交給同事。這個畫面關閉後就看不到了，也無法再查詢。</p>
          ) : (
            <p className="plain-text">系統不會顯示或保存，請自行轉交給同事。</p>
          )}
          <p className="muted">對方在其他裝置上已登入的狀態不會被立刻登出。需要立刻切斷時，請先停用帳號。</p>
          {!result.recorded && (
            <div className="notice notice-warn" role="status">
              <p>密碼已更新，但稽核紀錄沒有寫入成功。</p>
            </div>
          )}
          <div className="button-row">
            {shownPassword !== null && (
              <button type="button" className="button" onClick={() => void copy(shownPassword)}>
                {copied ? '已複製' : '複製密碼'}
              </button>
            )}
            <button type="button" className="button button-primary" onClick={onClose}>
              {locked ? '我已記下，關閉' : '關閉'}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate>
          <p className="plain-text">
            要重設「{account.display_name}」（{account.email}）的密碼。舊密碼會立刻失效。
          </p>
          <div className="field" role="radiogroup" aria-labelledby={`${id}-mode-label`}>
            <span className="field-label" id={`${id}-mode-label`}>
              新密碼
            </span>
            <div className="choice-group">
              <label className="choice">
                <input type="radio" name={`${id}-mode`} checked={mode === 'random'} onChange={() => setMode('random')} />
                隨機產生
                <span className="choice-tag">建議</span>
              </label>
              <label className="choice">
                <input type="radio" name={`${id}-mode`} checked={mode === 'custom'} onChange={() => setMode('custom')} />
                自行輸入
              </label>
            </div>
          </div>
          {mode === 'custom' && (
            <>
              <div className="field">
                <label className="field-label" htmlFor={`${id}-pw`}>
                  密碼
                </label>
                <PasswordInput id={`${id}-pw`} value={password} onChange={setPassword} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${id}-pw2`}>
                  再輸入一次密碼
                </label>
                <PasswordInput id={`${id}-pw2`} value={confirm} onChange={setConfirm} />
              </div>
            </>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? '重設中…' : '重設密碼'}
            </button>
            <button type="button" className="button" onClick={onClose}>
              取消
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
