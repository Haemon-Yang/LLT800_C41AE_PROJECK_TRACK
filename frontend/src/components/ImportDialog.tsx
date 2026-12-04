import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { ApiError, userMessage } from '../api/errors';
import { countDuplicates, type ParseResult } from '../lib/exchange';
import type { ImportResult, ImportRow, Project, RowError } from '../types';

interface ImportDialogProps {
  project: Project;
  filename: string;
  parsed: ParseResult;
  /** 已載入的自己的事件，只用來預估重複筆數。 */
  existingRows: readonly ImportRow[];
  onClose: () => void;
  onImported: () => void;
}

type Phase =
  | { kind: 'preview' }
  | { kind: 'importing' }
  | { kind: 'done'; result: ImportResult }
  | { kind: 'failed'; message: string; details: RowError[] };

function describeRow(error: RowError): string {
  return error.row === 0 ? `檔案：${error.message}` : `第 ${error.row} 列：${error.message}`;
}

export function ImportDialog({ project, filename, parsed, existingRows, onClose, onImported }: ImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'preview' });
  const hasErrors = parsed.errors.length > 0;
  const duplicates = hasErrors ? 0 : countDuplicates(parsed.rows, existingRows);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  async function confirm() {
    setPhase({ kind: 'importing' });
    try {
      const result = await api.importEvents(project.id, parsed.rows);
      setPhase({ kind: 'done', result });
      onImported();
    } catch (error) {
      setPhase({
        kind: 'failed',
        message: userMessage(error),
        details: error instanceof ApiError ? error.details : [],
      });
    }
  }

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="import-title" onClose={onClose}>
      <h2 id="import-title">匯入預覽</h2>
      <p className="muted">
        檔案：{filename}　匯入到：{project.name}
      </p>

      {phase.kind === 'preview' && hasErrors && (
        <>
          <p className="notice notice-error" role="alert">
            檔案有 {parsed.errors.length} 個問題，整批不會匯入。請修正後重新選擇檔案。
          </p>
          <ul className="error-list">
            {parsed.errors.map((error, index) => (
              <li key={index}>{describeRow(error)}</li>
            ))}
          </ul>
        </>
      )}

      {phase.kind === 'preview' && !hasErrors && (
        <>
          <p>
            共 {parsed.rows.length} 筆，預估重複 {duplicates} 筆會被跳過，約 {parsed.rows.length - duplicates} 筆會新增。
          </p>
          <p className="muted">匯入的事件都會歸給你本人。預估只比對目前載入的事件，實際結果以寫入後的回報為準。</p>
        </>
      )}

      {phase.kind === 'importing' && <p role="status">匯入中…</p>}

      {phase.kind === 'done' && (
        <p className="notice" role="status">
          已新增 {phase.result.created} 筆，跳過重複 {phase.result.skipped_duplicates} 筆。
        </p>
      )}

      {phase.kind === 'failed' && (
        <>
          <p className="notice notice-error" role="alert">
            {phase.message}
          </p>
          {phase.details.length > 0 && (
            <ul className="error-list">
              {phase.details.map((error, index) => (
                <li key={index}>{describeRow(error)}</li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="button-row">
        {phase.kind === 'preview' && !hasErrors && (
          <button type="button" className="button button-primary" onClick={confirm}>
            確認匯入
          </button>
        )}
        <button type="button" className="button" onClick={() => dialogRef.current?.close()} disabled={phase.kind === 'importing'}>
          {phase.kind === 'done' ? '完成' : '取消'}
        </button>
      </div>
    </dialog>
  );
}
