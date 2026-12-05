import type { RowError } from '../types';

export type ApiErrorCode = 'version_conflict' | 'forbidden' | 'not_found' | 'validation' | 'network' | 'unexpected';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  /** 匯入驗證失敗時的逐筆原因。 */
  readonly details: RowError[];

  constructor(code: ApiErrorCode, message: string, details: RowError[] = []) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}

/** 資料庫回傳的欄位問題鍵（遷移檔 PB422 的 message）對應的說明。最終判斷在資料庫，這裡只負責說明。 */
export const VALIDATION_MESSAGES: Readonly<Record<string, string>> = {
  invalid_date: '日期格式錯誤',
  future_date: '日期不可晚於今天',
  invalid_today: '這台電腦的日期與伺服器相差太多，請檢查日期與時間設定',
  what_required: '「做了什麼」為必填',
  what_too_long: '「做了什麼」太長',
  result_too_long: '「成果」太長',
  motivation_too_long: '「動機」太長',
  category_conflict: '類別不可同時有固定與自行輸入',
  category_inactive: '類別不存在或已停用',
  category_blank: '類別不可只有空白',
  category_too_long: '類別太長',
  tag_invalid: 'tag 名稱不合法',
  event_deleted: '已刪除的事件要先還原才能修改',
  invalid_state: '事件的刪除狀態已經改變，請重新載入',
  rows_not_array: '檔案內容格式錯誤',
  row_not_object: '這一列必須是物件',
  unknown_field: '不可包含多餘的欄位',
  wrong_type: '欄位型別錯誤',
  too_many_rows: '單次匯入筆數超過上限',
  import_invalid: '匯入內容有錯誤，整批未寫入',
};

export function validationMessage(key: string): string {
  return VALIDATION_MESSAGES[key] ?? '資料不合法';
}

/** 顯示給使用者的通用說明，不顯示資料庫或服務的原始訊息。 */
export function userMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'version_conflict':
        return '這筆事件已被修改，請重新載入後再試。';
      case 'forbidden':
        return '沒有權限執行這個動作。';
      case 'not_found':
        return '找不到這筆事件，可能已被刪除。';
      case 'validation':
        return error.message;
      case 'network':
        return '無法連線到資料服務，請稍後重試。';
      case 'unexpected':
        return '發生未預期的錯誤，請稍後重試。';
    }
  }
  return '發生未預期的錯誤，請稍後重試。';
}
