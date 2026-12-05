import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 純 JS 工具，沒有型別宣告
import { validate } from '../tools/config.mjs';

describe('backend/config/settings.json', () => {
  it('目前的設定檔通過驗證', () => {
    const settings = JSON.parse(readFileSync(new URL('../config/settings.json', import.meta.url), 'utf8'));
    expect(validate(settings)).toEqual([]);
  });

  it('拒絕不認得的名稱、非整數與超出範圍的值', () => {
    expect(validate({ import_max_rows: 1000, future_days_allowed: 0, typo: 1 })).toEqual(['不認得的設定：typo']);
    expect(validate({ import_max_rows: 0, future_days_allowed: 0 })).toHaveLength(1);
    expect(validate({ import_max_rows: 10.5, future_days_allowed: 0 })).toHaveLength(1);
    expect(validate({ import_max_rows: '1000', future_days_allowed: 0 })).toHaveLength(1);
    expect(validate({ import_max_rows: 1000, future_days_allowed: 99 })).toHaveLength(1);
    expect(validate({ import_max_rows: 1000 })).toHaveLength(1);
  });
});
