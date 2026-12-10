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
  future_date: '開始日不可晚於今天',
  due_before_start: '期限不可早於開始日',
  invalid_due_date: '期限格式錯誤',
  status_basic_invalid: 'Basic 狀態不正確',
  status_agile_invalid: 'Agile 狀態不正確',
  links_invalid: '連結格式不正確（需 http:// 或 https:// 開頭、最多 10 個）',
  assignee_invalid: '被指派人必須是這個 project 的其他成員',
  not_assigned: '這個事件不是指派的事件',
  not_member: '對象必須是這個 project 已核准的成員',
  invalid_today: '這台電腦的日期與伺服器相差太多，請檢查日期與時間設定',
  what_required: '「做了什麼」為必填',
  what_too_long: '「做了什麼」太長',
  result_too_long: '「成果」太長',
  motivation_too_long: '「動機」太長',
  title_too_long: '「標題」太長（最多 100 字）',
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
  project_not_empty: '這個 project 已經有事件，不能刪除。可以改用「封存」。',
};

export function validationMessage(key: string): string {
  return VALIDATION_MESSAGES[key] ?? '資料不合法';
}

const WEAK_PASSWORD_REASONS: Readonly<Record<string, string>> = {
  length: '長度不足',
  characters: '缺少需要的字元類型',
  pwned: '出現在已外洩的密碼清單',
};

/** 建立帳號失敗時給管理者看的具體原因。body 是 Edge Function 回的分類碼；看不懂就用通用說明。 */
export function createFailureMessage(body: unknown): string {
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  switch (record.reason) {
    case 'weak_password': {
      const reasons = Array.isArray(record.reasons)
        ? record.reasons.flatMap((r) => (typeof r === 'string' && WEAK_PASSWORD_REASONS[r] ? [WEAK_PASSWORD_REASONS[r]] : []))
        : [];
      return reasons.length > 0 ? `密碼不符合後台的規則：${reasons.join('、')}。` : '密碼不符合後台的規則，請換一個更複雜的密碼。';
    }
    case 'exists':
      return '這個 Email 已經有帳號。';
    case 'rejected':
      return '這個 Email 不被允許建立帳號。';
  }
  if (record.error === 'invalid_input') return 'Email 格式不正確，或密碼超過 72 個字元。';
  return '無法建立帳號，請稍後再試。';
}

/** 重設密碼失敗時給管理者看的具體原因。 */
export function resetFailureMessage(body: unknown): string {
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (record.reason === 'same_password') return '新密碼不能和目前的密碼相同。';
  if (record.reason === 'weak_password') return createFailureMessage(body);
  if (record.error === 'invalid_input') return '密碼不可空白，也不可超過 72 個字元。';
  return '無法重設密碼，請稍後再試。';
}

/** 移除帳號失敗時給管理者看的具體原因。 */
export function removeFailureMessage(body: unknown): string {
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (record.error === 'not_disabled') return '要先停用帳號，才能移除。';
  if (record.error === 'already_removed') return '這個帳號已經移除了。';
  return '無法移除帳號，請稍後再試。';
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
