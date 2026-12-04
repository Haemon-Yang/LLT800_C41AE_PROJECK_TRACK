import { useCallback, useEffect, useState } from 'react';

export interface AsyncState<T> {
  status: 'loading' | 'success' | 'error';
  /** 重新載入期間保留上一次成功的資料，畫面不用跳回骨架。 */
  data: T | null;
  error: Error | null;
}

/**
 * 載入非同步資料。deps 變動或呼叫 reload 時重新載入；
 * 過期的回應（舊請求比新請求晚回來）會被丟棄，不會蓋掉新結果。
 */
export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> & { reload: () => void } {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading', data: null, error: null });
  const [reloadCount, setReloadCount] = useState(0);
  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  useEffect(() => {
    let stale = false;
    setState((previous) => ({ status: 'loading', data: previous.data, error: null }));
    load().then(
      (data) => {
        if (!stale) setState({ status: 'success', data, error: null });
      },
      (error: unknown) => {
        if (!stale) {
          setState((previous) => ({
            status: 'error',
            data: previous.data,
            error: error instanceof Error ? error : new Error(String(error)),
          }));
        }
      },
    );
    return () => {
      stale = true;
    };
    // load 每次 render 都是新函式；是否重新載入只由 deps 與 reloadCount 決定。
  },[...deps, reloadCount]);

  return { ...state, reload };
}
