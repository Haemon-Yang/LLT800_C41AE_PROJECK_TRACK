import { describe, expect, it } from 'vitest';
import { checkDisplayName, DISPLAY_NAME_MAX } from './profile';

describe('checkDisplayName', () => {
  it('空白或只有空白字元', () => {
    expect(checkDisplayName('')).toBe('blank');
    expect(checkDisplayName('   ')).toBe('blank');
  });
  it('長度以字元計，前後空白不算', () => {
    expect(checkDisplayName('a'.repeat(DISPLAY_NAME_MAX))).toBeNull();
    expect(checkDisplayName(` ${'a'.repeat(DISPLAY_NAME_MAX)} `)).toBeNull();
    expect(checkDisplayName('a'.repeat(DISPLAY_NAME_MAX + 1))).toBe('too_long');
    expect(checkDisplayName('名'.repeat(DISPLAY_NAME_MAX))).toBeNull();
  });
  it('一般名稱通過', () => {
    expect(checkDisplayName('Haemon（admin）')).toBeNull();
  });
});
