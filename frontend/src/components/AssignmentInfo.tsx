import type { EventRow, Member } from '../types';

/** 詳細頁（dl 裡）的指派資訊列；不是指派的事件不顯示。 */
export function AssignmentInfo({
  event,
  usersById,
}: {
  event: Pick<EventRow, 'user_id' | 'assignee_id' | 'assigned_date' | 'full_control'>;
  usersById: ReadonlyMap<string, Member>;
}) {
  if (event.assignee_id === null) return null;
  const assignee = usersById.get(event.assignee_id)?.display_name ?? '（已離開或停用）';
  return (
    <>
      <dt>被指派人</dt>
      <dd>{assignee}</dd>
      <dt>指派日</dt>
      <dd>{event.assigned_date}</dd>
      <dt>全權交付</dt>
      <dd>{event.full_control ? '是：被指派人可修改內容、日期與 Agile 狀態' : '否：被指派人只能改 Basic 狀態'}</dd>
      {!usersById.has(event.user_id) && (
        <>
          <dt>指派人</dt>
          <dd className="muted">指派人已停用或已離開 project，紀錄保留；需要管理者指定新的 lead。</dd>
        </>
      )}
    </>
  );
}
