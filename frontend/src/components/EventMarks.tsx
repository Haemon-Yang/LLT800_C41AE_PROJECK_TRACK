import { NEUTRAL_MARKER_COLOR } from '../config';
import { categoryLabel } from '../lib/draft';
import { safeColor } from '../lib/format';
import type { Category, EventRecord } from '../types';
import { Icon } from './Icon';

/** 類別：固定類別帶該類別的顏色；自行輸入或未分類用灰色。 */
export function CategoryChip({ event, categoriesById }: { event: Pick<EventRecord, 'category_id' | 'category_custom'>; categoriesById: ReadonlyMap<string, Category> }) {
  const category = event.category_id === null ? undefined : categoriesById.get(event.category_id);
  const color = category ? safeColor(category.color, NEUTRAL_MARKER_COLOR) : NEUTRAL_MARKER_COLOR;
  return (
    <span className="category-chip" style={{ '--chip': color } as React.CSSProperties}>
      <span className="legend-dot" />
      <span className="plain-text">{categoryLabel(event, categoriesById) ?? '未分類'}</span>
    </span>
  );
}

/** tag：標籤圖示加名稱；沒有 tag 顯示「—」。 */
export function TagList({ names }: { names: readonly string[] }) {
  if (names.length === 0) {
    return (
      <span className="muted" aria-label="沒有 tag">
        —
      </span>
    );
  }
  return (
    <span className="event-tags">
      <Icon name="tag" size={14} />
      <span className="plain-text">{names.join('、')}</span>
    </span>
  );
}
