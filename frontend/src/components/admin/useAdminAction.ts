import { useState } from 'react';
import { userMessage } from '../../api/errors';

/**
 * 管理者畫面的動作執行器：同一時間只跑一個，失敗顯示通用說明（不顯示原始錯誤），成功後呼叫 onDone 重新載入。
 */
export function useAdminAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      onDone();
      return true;
    } catch (failure) {
      setError(userMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(null) };
}
