// 時間軸標記的位置與合併。純函式，不碰 DOM。合併只影響顯示，不改資料。

import { dateToDayNumber } from './dates';
import type { TimelineEvent } from '../types';

export interface MarkerCluster<T extends TimelineEvent> {
  /** 群組第一筆事件的位置，單位像素，距範圍起點。 */
  x: number;
  events: T[];
}

/** 日期距範圍起點的像素位置（取該日格子的中心）。 */
export function dayToX(day: number, rangeStartDay: number, pxPerDay: number): number {
  return (day - rangeStartDay) * pxPerDay + pxPerDay / 2;
}

/**
 * 把同一人的事件依日期排序，與群組第一筆的像素距離小於 minGapPx 者併入同一群。
 * 以群組起點為準而不是前一筆，避免連鎖相黏變成無限長的群組。
 */
export function clusterEvents<T extends TimelineEvent>(
  events: readonly T[],
  rangeStartDay: number,
  pxPerDay: number,
  minGapPx: number,
): MarkerCluster<T>[] {
  const sorted = [...events].sort(
    (a, b) => dateToDayNumber(a.event_date) - dateToDayNumber(b.event_date) || a.id.localeCompare(b.id),
  );
  const clusters: MarkerCluster<T>[] = [];
  for (const event of sorted) {
    const x = dayToX(dateToDayNumber(event.event_date), rangeStartDay, pxPerDay);
    const current = clusters[clusters.length - 1];
    if (current && x - current.x < minGapPx) {
      current.events.push(event);
    } else {
      clusters.push({ x, events: [event] });
    }
  }
  return clusters;
}
