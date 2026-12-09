import { describe, expect, it } from 'vitest';
import { createFailureMessage, resetFailureMessage, userMessage } from './errors';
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
      { row: 3, message: '開始日不可晚於今天' },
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

describe('createFailureMessage：建立帳號失敗時給管理者的原因', () => {
  it('密碼不符規則：列出缺哪一項，看不懂的原因略過', () => {
    expect(createFailureMessage({ reason: 'weak_password', reasons: ['length', 'characters'] })).toBe(
      '密碼不符合後台的規則：長度不足、缺少需要的字元類型。',
    );
    expect(createFailureMessage({ reason: 'weak_password', reasons: ['pwned', 'zzz'] })).toBe('密碼不符合後台的規則：出現在已外洩的密碼清單。');
    expect(createFailureMessage({ reason: 'weak_password', reasons: [] })).toContain('密碼不符合後台的規則');
  });
  it('已存在、被拒絕、輸入錯誤', () => {
    expect(createFailureMessage({ reason: 'exists' })).toBe('這個 Email 已經有帳號。');
    expect(createFailureMessage({ reason: 'rejected' })).toBe('這個 Email 不被允許建立帳號。');
    expect(createFailureMessage({ error: 'invalid_input' })).toContain('Email 格式');
  });
  it('其他或不是物件：通用說明，不洩漏原始內容', () => {
    for (const body of [null, 'oops', 5, { reason: 'other' }, { reason: 'something', detail: 'secret' }]) {
      expect(createFailureMessage(body)).toBe('無法建立帳號，請稍後再試。');
    }
  });
});

describe('resetFailureMessage：重設密碼失敗時給管理者的原因', () => {
  it('說明具體原因，看不懂的用通用說明', () => {
    expect(resetFailureMessage({ reason: 'same_password' })).toBe('新密碼不能和目前的密碼相同。');
    expect(resetFailureMessage({ reason: 'weak_password', reasons: ['length'] })).toBe('密碼不符合後台的規則：長度不足。');
    expect(resetFailureMessage({ error: 'invalid_input' })).toContain('72');
    for (const body of [null, {}, { reason: 'other' }, 'x']) {
      expect(resetFailureMessage(body)).toBe('無法重設密碼，請稍後再試。');
    }
  });
});
