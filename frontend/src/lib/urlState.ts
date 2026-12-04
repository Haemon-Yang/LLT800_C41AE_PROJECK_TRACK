// 網址 <-> 畫面狀態（所選檢視與篩選條件）。不放個人資料與內文。

import { DEFAULT_VIEW, parseView, type ViewId } from './view';
import { filtersFromParams, filtersToParams, type Filters } from './filters';
import type { DateString } from '../types';

export interface UrlState {
  view: ViewId;
  filters: Filters;
}

export function parseUrlState(search: string, today: DateString): UrlState {
  return { view: parseView(search), filters: filtersFromParams(new URLSearchParams(search), today) };
}

export function toSearch(state: UrlState, today: DateString): string {
  const params = filtersToParams(state.filters, today);
  if (state.view !== DEFAULT_VIEW) params.set('view', state.view);
  const query = params.toString();
  return query === '' ? window.location.pathname : `?${query}`;
}
