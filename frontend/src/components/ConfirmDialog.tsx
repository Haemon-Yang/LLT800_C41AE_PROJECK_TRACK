import { useEffect, useRef } from 'react';
import { isBackdropClick } from '../lib/dialog';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** 破壞性動作用紅色按鈕。 */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 需要使用者確認的動作（例如標記刪除）。Esc 或取消都不會執行。 */
export function ConfirmDialog({ title, message, confirmLabel, danger = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} className="dialog dialog-small" aria-labelledby="confirm-title" onClose={onCancel} onClick={(event) => isBackdropClick(event) && onCancel()}>
      <h2 id="confirm-title">{title}</h2>
      <p className="plain-text">{message}</p>
      <div className="button-row">
        <button type="button" className={danger ? 'button button-danger-solid' : 'button button-primary'} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="button" onClick={onCancel} autoFocus>
          取消
        </button>
      </div>
    </dialog>
  );
}

/** 刪除確認的說明文字。 */
export function deleteMessage(date: string, what: string): string {
  const shortWhat = what.length > 60 ? `${what.slice(0, 60)}…` : what;
  return `${date}　${shortWhat}\n\n這只是標記刪除，資料不會真的消失；之後勾選「顯示自己已刪除的事件」就能還原。`;
}
