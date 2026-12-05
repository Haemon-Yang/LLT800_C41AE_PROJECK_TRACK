import { describe, expect, it } from 'vitest';
import { userMessage } from './errors';
import { toApiError } from './supabase';

describe('toApiError：資料庫錯誤碼對應', () => {
  it('權限類錯誤是 forbidden', () => {
    expect(toApiError({ code: 'PB403', message: 'forbidden' }).code).toBe('forbidden');
    expect(toApiError({ code: '42501', message: 'permission denied for table events' }).code).toBe('forbidden');
  });

  it('找不到', () => {
    expect(toApiError({ code: 'PB404', message: 'not_found' }).code).toBe('not_found');
  });

  it('版本衝突與最後一位管理者分開', () => {
    expect(toApiError({ code: 'PB409', message: 'version_conflict' }).code).toBe('version_conflict');
    expect(toApiError({ code: 'PB409', message: 'last_admin' }).code).toBe('forbidden');
  });

  it('欄位問題轉成說明文字，不顯示原始鍵', () => {
    const error = toApiError({ code: 'PB422', message: 'what_required' });
    expect(error.code).toBe('validation');
    expect(error.message).toBe('「做了什麼」為必填');
  });

  it('使用者電腦的日期與伺服器差太多有專屬說明', () => {
    expect(toApiError({ code: 'PB422', message: 'invalid_today' }).message).toBe('這台電腦的日期與伺服器相差太多，請檢查日期與時間設定');
  });

  it('不認得的欄位鍵用通用說明', () => {
    expect(toApiError({ code: 'PB422', message: 'something_new' }).message).toBe('資料不合法');
  });

  it('匯入失敗帶逐列原因（列號與說明）', () => {
    const details = JSON.stringify([
      { row: 2, message: 'what_required' },
      { row: 3, message: 'future_date' },
    ]);
    const error = toApiError({ code: 'PB422', message: 'import_invalid', details });
    expect(error.details).toEqual([
      { row: 2, message: '「做了什麼」為必填' },
      { row: 3, message: '日期不可晚於今天' },
    ]);
  });

  it('逐列原因不是合法 JSON 時不丟例外', () => {
    expect(toApiError({ code: 'PB422', message: 'import_invalid', details: 'not json' }).details).toEqual([]);
  });

  it('沒有錯誤碼代表連不上服務（網路），不是權限或空資料', () => {
    expect(toApiError({ code: '', message: 'TypeError: Failed to fetch' }).code).toBe('network');
    expect(toApiError({ message: 'TypeError: Failed to fetch' }).code).toBe('network');
  });

  it('其他資料庫錯誤是未預期，使用者看到通用文字而不是原始訊息', () => {
    const error = toApiError({ code: 'XX000', message: 'relation "x" does not exist' });
    expect(error.code).toBe('unexpected');
    expect(userMessage(error)).toBe('發生未預期的錯誤，請稍後重試。');
    expect(userMessage(error)).not.toContain('relation');
  });

  it('重複名稱與仍被使用的資料有明確說明', () => {
    expect(toApiError({ code: '23505', message: 'duplicate key' }).message).toBe('名稱已經存在');
    expect(toApiError({ code: '23503', message: 'fk violation' }).code).toBe('validation');
  });
});
