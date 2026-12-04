import type { RowError } from '../types';

export type ApiErrorCode = 'version_conflict' | 'forbidden' | 'not_found' | 'validation' | 'network';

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
    }
  }
  return '發生未預期的錯誤，請稍後重試。';
}
