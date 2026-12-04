// 會變動的數值集中在這裡，不散在元件裡（見 docs/dev_guidelines/02_code_quality.md）。
// 長度上限的最終判斷在資料庫，這裡的值只用來先提示，要與資料庫設定一致。

export const LIMITS = {
  what: 2000,
  result: 2000,
  motivation: 2000,
  category_custom: 50,
  tag_name: 30,
} as const;

/** 事件日期可晚於今天幾天。預設 0（見 docs/data_model.md）。 */
export const FUTURE_DAYS_ALLOWED = 0;

/** 時間軸與表格預設載入最近幾天。 */
export const DEFAULT_RANGE_DAYS = 90;

/** 視窗回到前景且距離上次載入超過這個毫秒數時自動重新整理。 */
export const AUTO_REFRESH_AFTER_MS = 5 * 60 * 1000;

/** 時間軸上兩個標記的最小像素距離，小於它就合併。 */
export const MARKER_MIN_GAP_PX = 22;

/** 匯入匯出檔案的格式版本。 */
export const SCHEMA_VERSION = 1;

/** 自行輸入或未分類的事件使用的中性色。 */
export const NEUTRAL_MARKER_COLOR = '#6b7280';
