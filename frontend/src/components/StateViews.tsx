import { Icon } from './Icon';

/** 載入中：保留版面骨架，不讓畫面跳動。 */
export function Skeleton({ label = '載入中' }: { label?: string }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">{label}…</span>
      <div className="skeleton-bar skeleton-bar-wide" />
      <div className="skeleton-bar" />
      <div className="skeleton-bar" />
      <div className="skeleton-bar skeleton-bar-short" />
    </div>
  );
}

/** 錯誤：說明哪裡失敗並提供重試，不用空畫面或預設值掩蓋。 */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state-box state-error" role="alert">
      <p className="state-title">載入失敗</p>
      <p>{message}</p>
      <button type="button" className="button" onClick={onRetry}>
        <Icon name="refresh" size={16} />
        重試
      </button>
    </div>
  );
}

/** 查詢成功但沒有資料。 */
export function EmptyState({ canClear, onClear }: { canClear: boolean; onClear: () => void }) {
  return (
    <div className="state-box" role="status">
      <p className="state-title">目前篩選條件下沒有事件</p>
      <p>可以調整日期範圍或篩選條件，或是新增一筆事件。</p>
      {canClear && (
        <button type="button" className="button" onClick={onClear}>
          清除篩選
        </button>
      )}
    </div>
  );
}
