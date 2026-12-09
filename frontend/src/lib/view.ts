// 側邊選單的檢視。所選檢視放在網址 ?view=，方便分享；不放任何個人資料。

export const VIEW_IDS = ['overview', 'mine', 'timeline', 'records', 'assign'] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export const DEFAULT_VIEW: ViewId = 'overview';

/** 從 location.search 取出檢視。不認得的值一律退回預設，不報錯。 */
export function parseView(search: string): ViewId {
  const value = new URLSearchParams(search).get('view');
  return VIEW_IDS.find((id) => id === value) ?? DEFAULT_VIEW;
}
