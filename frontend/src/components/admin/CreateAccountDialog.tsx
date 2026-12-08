// 管理者建立帳號。建立由伺服器端函式代為執行（前端沒有高權限金鑰），權限由資料庫強制。
// 初始密碼有兩種方式：
//   - 隨機產生（建議）：伺服器產生，只在「建立成功」這一步顯示一次。
//   - 自行輸入：管理者自己決定，伺服器不會回傳、畫面也不會再顯示。密碼規則由 Supabase Auth 強制，不符時會告訴管理者缺哪一項。
// 密碼只放在這個元件的記憶體裡，不寫入 localStorage、網址、console，視窗關閉就消失。
// 顯示隨機密碼時不能用 Esc 或點背景關閉，避免還沒記下就消失；要按「我已記下，關閉」。

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api';
import { userMessage } from '../../api/errors';
import { useAsync } from '../../hooks/useAsync';
import { PasswordInput } from '../PasswordInput';
import { isBackdropClick } from '../../lib/dialog';
import type { CreatedAccount } from '../../types';

type PasswordMode = 'random' | 'custom';

/** 建立後加入 project 的結果：成功的 project 名稱，與失敗的筆數。 */
interface JoinResult {
  joined: string[];
  failed: number;
}

export function CreateAccountDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<PasswordMode>('random');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAccount | null>(null);
  const [joinResult, setJoinResult] = useState<JoinResult>({ joined: [], failed: 0 });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const projects = useAsync(() => api.adminListProjects(), []);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (email.trim() === '') return setError('請填寫 Email。');
    if (mode === 'custom') {
      if (password === '') return setError('請輸入密碼。');
      if (password !== confirm) return setError('兩次輸入的密碼不一致。');
    }
    setBusy(true);
    setError(null);
    try {
      const account = await api.adminCreateAccount(email.trim(), name.trim(), mode === 'custom' ? password : null);
      setPassword('');
      setConfirm('');
      // 帳號已建立。加入 project 一個一個做，失敗不影響帳號，只在結果畫面提醒。
      const result: JoinResult = { joined: [], failed: 0 };
      for (const project of projects.data ?? []) {
        if (!selected.has(project.id)) continue;
        try {
          await api.adminAddProjectMember(project.id, account.id);
          result.joined.push(project.name);
        } catch {
          result.failed += 1;
        }
      }
      setJoinResult(result);
      setCreated(account);
      onCreated();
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

  function toggleProject(projectId: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(projectId);
    else next.delete(projectId);
    setSelected(next);
  }

  const shownPassword = created?.password ?? null;
  const locked = shownPassword !== null;
  const projectList = projects.data ?? [];
  return (
    <dialog
      ref={ref}
      className="dialog dialog-form"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onCancel={(event) => locked && event.preventDefault()}
      onClick={(event) => !locked && isBackdropClick(event) && onClose()}
    >
      <h2 id={`${id}-title`}>{created ? '帳號已建立' : '建立帳號'}</h2>
      {created ? (
        <div>
          <dl className="info-list">
            <dt>Email</dt>
            <dd className="plain-text">{created.email}</dd>
            {shownPassword !== null && (
              <>
                <dt>初始密碼</dt>
                <dd>
                  <code className="plain-text" data-testid="initial-password">
                    {shownPassword}
                  </code>
                </dd>
              </>
            )}
            {joinResult.joined.length > 0 && (
              <>
                <dt>所屬 project</dt>
                <dd className="plain-text">{joinResult.joined.join('、')}</dd>
              </>
            )}
          </dl>
          {shownPassword !== null ? (
            <p className="plain-text">請把初始密碼交給同事。這個畫面關閉後就看不到了，也無法再查詢。</p>
          ) : (
            <p className="plain-text">密碼是你剛才自己設定的，系統不會顯示或保存，請自行轉交給同事。</p>
          )}
          {joinResult.failed > 0 && (
            <div className="notice notice-warn" role="status">
              <p>有 {joinResult.failed} 個 project 沒有加入成功，請到「Project 與成員」處理。</p>
            </div>
          )}
          {!created.approved && (
            <div className="notice notice-warn" role="status">
              <p>帳號已建立，但狀態仍是「待核准」。請到帳號清單核准。</p>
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
          <div className="field">
            <label className="field-label" htmlFor={`${id}-email`}>
              Email
            </label>
            <input
              id={`${id}-email`}
              className="auth-input"
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-name`}>
              顯示名稱<small>可不填</small>
            </label>
            <input
              id={`${id}-name`}
              className="auth-input"
              type="text"
              autoComplete="off"
              maxLength={50}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="field" role="radiogroup" aria-labelledby={`${id}-mode-label`}>
            <span className="field-label" id={`${id}-mode-label`}>
              初始密碼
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

          <div className="field">
            <span className="field-label" id={`${id}-projects-label`}>
              所屬 project<small>可不選</small>
            </span>
            {projects.status === 'error' ? (
              <p className="muted">無法載入 project 清單，可以先建立帳號再加入。</p>
            ) : projectList.length === 0 ? (
              <p className="muted">{projects.status === 'loading' ? '載入中…' : '目前沒有 project。'}</p>
            ) : (
              <div className="chip-list" role="group" aria-labelledby={`${id}-projects-label`}>
                {projectList.map((project) => (
                  <label key={project.id} className="chip">
                    <input type="checkbox" checked={selected.has(project.id)} onChange={(e) => toggleProject(project.id, e.target.checked)} />
                    <span className="plain-text">{project.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? '建立中…' : '建立'}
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
