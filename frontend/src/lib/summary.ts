// 總覽用的彙整。純函式。

import type { DateString, TimelineEvent, TimelineUser } from '../types';

export interface UserSummary {
  user: TimelineUser;
  event_count: number;
  /** 最近一筆事件的日期；沒有事件時為 null。 */
  latest_date: DateString | null;
}

/** 每位使用者在傳入事件中的筆數與最近日期，依 display_name 排序。 */
export function summarizeByUser(
  users: readonly TimelineUser[],
  events: readonly TimelineEvent[],
): UserSummary[] {
  return [...users]
    .sort((a, b) => a.display_name.localeCompare(b.display_name))
    .map((user) => {
      const own = events.filter((e) => e.user_id === user.id);
      // YYYY-MM-DD 的字串順序等於日期順序。
      const latest = own.reduce<DateString | null>(
        (max, e) => (max === null || e.event_date > max ? e.event_date : max),
        null,
      );
      return { user, event_count: own.length, latest_date: latest };
    });
}
