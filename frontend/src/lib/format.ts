/** 時間戳（UTC）轉成使用者本地時間顯示。純日期（YYYY-MM-DD）不用這個，直接顯示字串。 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-TW', { hour12: false });
}

export function truncate(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength)}…`;
}

/** 只接受 #RRGGBB，其他一律用備用色，避免把資料裡的字串直接當樣式。 */
export function safeColor(value: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}
