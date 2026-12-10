// 會變動的數值集中在這裡，不散在元件裡（見 docs/dev_guidelines/02_code_quality.md）。
// 長度上限的最終判斷在資料庫，這裡的值只用來先提示，要與資料庫設定一致。

export const LIMITS = {
  title: 100,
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

/**
 * 視窗回到前景時自動重新整理；距離上次載入不到這個毫秒數就不重複載入（避免來回切換分頁時連發請求）。
 * 原本是 5 分鐘，2026-12-12 改成 5 秒：成員被移出 project、別人新增或標記刪除事件，回到分頁就要看到。
 */
export const AUTO_REFRESH_AFTER_MS = 5 * 1000;

/** 時間軸上兩個標記的最小像素距離，小於它就合併。 */
export const MARKER_MIN_GAP_PX = 22;

/** 匯出檔案的格式版本。2：加入期限、兩種狀態、連結。3：加入擁有者、被指派人（只供閱讀，匯入時忽略）。4：加入標題 title。 */
export const SCHEMA_VERSION = 4;
/** 匯入時認得的版本。1 的檔案沒有新欄位，補預設（無期限、done、closed、無連結）。 */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1, 2, 3, 4];

/** 連結的數量與長度上限，要與資料庫一致。 */
export const LINK_LIMITS = { max_count: 10, url: 2000, title: 100 } as const;

/** 自行輸入或未分類的事件使用的中性色。 */
export const NEUTRAL_MARKER_COLOR = '#6b7280';
