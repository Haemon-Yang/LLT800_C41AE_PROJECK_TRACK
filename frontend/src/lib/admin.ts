// 管理者帳號管理的純邏輯：排序、哪些按鈕該顯示、稽核紀錄的說明文字。
// 能不能做由資料庫決定（admin_* 函式與觸發器）；這裡只決定畫面上顯示或隱藏哪些按鈕，
// 並避免讓人按到一定會失敗的動作（對自己動手、動到最後一位管理者）。

import type { AdminAccount, AuditEntry, Role } from '../types';

/** 待核准排最前面，其次依顯示名稱。 */
export function sortAccounts(accounts: readonly AdminAccount[]): AdminAccount[] {
  const rank = { pending: 0, approved: 1, disabled: 2 } as const;
  // 已移除的排最後。
  const order = (a: AdminAccount) => (a.removed_at !== null ? 3 : rank[a.status]);
  return [...accounts].sort(
    (a, b) => order(a) - order(b) || a.display_name.localeCompare(b.display_name, 'zh-Hant') || a.id.localeCompare(b.id),
  );
}

export interface AccountActions {
  approve: boolean;
  disable: boolean;
  enable: boolean;
  /** 匿名化移除：只有已停用（且還沒移除）的帳號。 */
  remove: boolean;
  /** 可切換到的另一個角色；沒有就是 null。 */
  changeRoleTo: Role | null;
}

const NONE: AccountActions = { approve: false, disable: false, enable: false, remove: false, changeRoleTo: null };

/**
 * 對 target 能做哪些動作。自己一律不能（資料庫也擋）；
 * 最後一位（已核准的）管理者不能停用或降級（資料庫也擋）。
 */
export function accountActions(meId: string, target: AdminAccount, accounts: readonly AdminAccount[]): AccountActions {
  if (target.id === meId || target.removed_at !== null) return NONE;
  const approvedAdmins = accounts.filter((a) => a.role === 'admin' && a.status === 'approved').length;
  const lastAdmin = target.role === 'admin' && target.status === 'approved' && approvedAdmins <= 1;
  switch (target.status) {
    case 'pending':
      // 待核准可以核准，或直接拒絕（停用）。
      return { ...NONE, approve: true, disable: true };
    case 'approved':
      return {
        ...NONE,
        disable: !lastAdmin,
        changeRoleTo: lastAdmin ? null : target.role === 'admin' ? 'member' : 'admin',
      };
    case 'disabled':
      return { ...NONE, enable: true, remove: true };
  }
}

export const ROLE_LABELS: Record<Role, string> = { member: '一般成員', admin: '管理者' };
export const STATUS_LABELS = { pending: '待核准', approved: '已核准', disabled: '已停用' } as const;

export interface AuditNames {
  profile: ReadonlyMap<string, string>;
  project: ReadonlyMap<string, string>;
}

const UNKNOWN = '（已不存在或無法辨識）';

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * 把一筆稽核紀錄轉成一句話。只用 id 對照出名稱、狀態與筆數，
 * 不會出現事件內文或 email（資料庫本來就沒有記）。
 */
export function describeAudit(entry: AuditEntry, names: AuditNames): string {
  const who = entry.actor_id ? (names.profile.get(entry.actor_id) ?? UNKNOWN) : '系統';
  const target = (map: ReadonlyMap<string, string>) => (entry.target_id ? (map.get(entry.target_id) ?? UNKNOWN) : UNKNOWN);
  const detail = entry.detail as Record<string, unknown>;
  switch (entry.action) {
    case 'account.create':
      return `${who} 建立了帳號「${target(names.profile)}」`;
    case 'account.password_reset':
      return `${who} 重設了帳號「${target(names.profile)}」的密碼`;
    case 'account.remove': {
      const kept = typeof detail.events_kept === 'number' ? `，保留 ${detail.events_kept} 筆事件` : '';
      return `${who} 移除了帳號「${target(names.profile)}」${kept}`;
    }
    case 'account.approve':
      return `${who} 核准了帳號「${target(names.profile)}」`;
    case 'account.enable':
      return `${who} 啟用了帳號「${target(names.profile)}」`;
    case 'account.disable':
      return `${who} 停用了帳號「${target(names.profile)}」`;
    case 'account.role_change': {
      const to = str(detail.to);
      const label = to === 'admin' || to === 'member' ? ROLE_LABELS[to] : '其他角色';
      return `${who} 把「${target(names.profile)}」的角色改成${label}`;
    }
    case 'account.status_change':
      return `${who} 變更了帳號「${target(names.profile)}」的狀態`;
    case 'project.create':
      return `${who} 建立了 project「${target(names.project)}」`;
    case 'project.archive':
      return `${who} 封存了 project「${target(names.project)}」`;
    case 'project.restore':
      return `${who} 還原了 project「${target(names.project)}」`;
    case 'project.delete':
      return `${who} 刪除了 project「${str(detail.name) ?? UNKNOWN}」`;
    case 'project.member_add':
    case 'project.member_remove': {
      const member = str(detail.user_id);
      const memberName = member ? (names.profile.get(member) ?? UNKNOWN) : UNKNOWN;
      const verb = entry.action === 'project.member_add' ? '加入' : '移出';
      return `${who} 把「${memberName}」${verb} project「${target(names.project)}」`;
    }
    // 類別屬於 project，管理者不一定是該 project 的成員，所以只說在哪個 project，不顯示類別名稱。
    // 搬成 per-project 之前的舊紀錄沒有 project_id，就只說做了什麼。
    case 'category.create':
    case 'category.update': {
      const projectId = str(detail.project_id);
      const where = projectId ? ` project「${names.project.get(projectId) ?? UNKNOWN}」的` : '';
      if (entry.action === 'category.create') return `${who} 新增了${where}固定類別`;
      const now = detail.is_active;
      const was = detail.was_active;
      const change = now === false && was === true ? '（已停用）' : now === true && was === false ? '（已啟用）' : '';
      return `${who} 修改了${where}固定類別${change}`;
    }
    case 'tag.create':
      return `${who} 新增了 tag「${str(detail.name) ?? UNKNOWN}」`;
    case 'tag.rename':
      return `${who} 修改了 tag 名稱`;
    case 'tag.delete':
      return `${who} 刪除了 tag「${str(detail.name) ?? UNKNOWN}」`;
    case 'event.create':
    case 'event.update':
    case 'event.delete':
    case 'event.restore': {
      const verb = { 'event.create': '新增', 'event.update': '修改', 'event.delete': '標記刪除', 'event.restore': '還原' }[entry.action];
      return `${who} ${verb}了一筆事件（內容不記在這裡）`;
    }
    case 'event.import': {
      const created = typeof detail.created === 'number' ? detail.created : null;
      return `${who} 匯入了事件${created === null ? '' : `（新增 ${created} 筆）`}`;
    }
    default:
      return `${who} 執行了 ${entry.action}`;
  }
}
