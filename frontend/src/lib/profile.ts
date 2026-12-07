// 顯示名稱的規則。資料庫另有同一份檢查（非空白、50 字內），這裡只負責事先提示。

export const DISPLAY_NAME_MAX = 50;

export type DisplayNameProblem = 'blank' | 'too_long';

export function checkDisplayName(raw: string): DisplayNameProblem | null {
  const name = raw.trim();
  if (name === '') return 'blank';
  if ([...name].length > DISPLAY_NAME_MAX) return 'too_long';
  return null;
}

export const DISPLAY_NAME_MESSAGES: Record<DisplayNameProblem, string> = {
  blank: '顯示名稱不可空白。',
  too_long: `顯示名稱最多 ${DISPLAY_NAME_MAX} 個字。`,
};
