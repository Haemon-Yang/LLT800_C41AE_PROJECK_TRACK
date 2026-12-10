// 畫面使用的型別。資料表欄位的來源是由資料庫結構產生的 src/api/database.types.ts
// （在 backend/ 執行 npm run types）。兩邊不一致時以產生的型別為準。

/** 純日期 YYYY-MM-DD，沒有時區。 */
export type DateString = string;

export type Role = 'member' | 'admin';
export type AccountStatus = 'pending' | 'approved' | 'disabled';

/** 使用者。其他成員只看得到 display_name，email 不在前端型別裡。 */
export interface Profile {
  id: string;
  display_name: string;
  role: Role;
  status: AccountStatus;
}

/** 同一個 project 的成員。其他人只看得到 display_name（role、status 只有本人與管理者讀得到）。 */
export type Member = Pick<Profile, 'id' | 'display_name'> & {
  /** 是不是這個 project 的 lead（可以指派事件）。只有管理者能設定。 */
  is_lead?: boolean;
  /** 帳號已被管理者移除（名字與事件保留）。不是成員，不能被指派。 */
  is_removed?: boolean;
};

/** 使用者可以隸屬多個 project；事件屬於單一 project。 */
export interface Project {
  id: string;
  name: string;
}

/** 管理者看到的 project：多一個是否已封存（封存的 project 不出現在任何人的清單，資料保留）。 */
export interface AdminProject extends Project {
  archived: boolean;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  sort_order: number;
  is_active: boolean;
}

/** project 內共用的 tag：同一 project 的成員用同一組。 */
export interface Tag {
  id: string;
  project_id: string;
  name: string;
}

/** 執行者自己的進度。 */
export type BasicStatus = 'todo' | 'doing' | 'done';
/** 需求面的正式狀態。 */
export type AgileStatus = 'new' | 'active' | 'resolved' | 'closed';

/** 事件附的連結。url 只接受 http(s)（資料庫強制）；title 可為空字串。 */
export interface EventLink {
  url: string;
  title: string;
}

export interface EventRow {
  id: string;
  project_id: string;
  user_id: string;
  event_date: DateString;
  /** 標題：一句話概括，選填（舊事件為空字串），最多 100 字。 */
  title: string;
  what: string;
  result: string;
  motivation: string;
  category_id: string | null;
  category_custom: string | null;
  /** 期限，可為空（沒有期限）、可為未來；不可早於 event_date（開始日）。 */
  due_date: DateString | null;
  status_basic: BasicStatus;
  status_agile: AgileStatus;
  links: EventLink[];
  /** 被指派人。空代表不是指派的事件；擁有者（user_id）就是指派人（lead）。 */
  assignee_id: string | null;
  /** 指派當天；改派時重新記錄。 */
  assigned_date: DateString | null;
  /** lead 把全權交給被指派人：被指派人可改內容、日期、Agile 狀態。 */
  full_control: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** 事件加上它掛的 tag（資料庫是 event_tags 關聯表）。 */
export interface EventRecord extends EventRow {
  tag_ids: string[];
}

/** 新增或修改事件時送出的內容。tag 以名稱給，只會掛在擁有者自己的 tag 上。 */
export interface EventInput {
  event_date: DateString;
  title: string;
  what: string;
  result: string;
  motivation: string;
  category_id: string | null;
  category_custom: string | null;
  tag_names: string[];
  due_date: DateString | null;
  status_basic: BasicStatus;
  status_agile: AgileStatus;
  links: EventLink[];
}

export type ChangeType = 'create' | 'update' | 'delete' | 'restore';

export interface EventSnapshot {
  event_date: DateString;
  /** 加入標題之前的舊版本快照沒有。 */
  title?: string;
  /** 以下四個欄位在加入工作項目功能之前的舊版本快照沒有。 */
  due_date?: DateString | null;
  status_basic?: BasicStatus;
  status_agile?: AgileStatus;
  links?: EventLink[];
  /** 以下三個欄位在加入指派功能之前的舊版本快照沒有。 */
  assignee_id?: string | null;
  assigned_date?: DateString | null;
  full_control?: boolean;
  what: string;
  result: string;
  motivation: string;
  category: string | null;
  tags: string[];
}

export interface EventRevision {
  id: string;
  event_id: string;
  revision: number;
  change_type: ChangeType;
  changed_at: string;
  changed_by: string;
  snapshot: EventSnapshot;
}

export interface EventQuery {
  project_id: string;
  from: DateString;
  to: DateString;
  include_own_deleted: boolean;
}

/** 匯入匯出檔案中的一筆事件（見 docs/data_model.md）。category 空字串代表未分類。 */
export interface ImportRow {
  event_date: DateString;
  title: string;
  what: string;
  result: string;
  motivation: string;
  category: string;
  tags: string[];
  /** 空字串代表沒有期限。 */
  due_date: string;
  status_basic: BasicStatus;
  status_agile: AgileStatus;
  links: EventLink[];
}

/** 匯出用：多了擁有者與被指派人的顯示名稱（只供閱讀，匯入時忽略，事件一律歸給匯入者）。 */
export interface ExportRow extends ImportRow {
  owner: string;
  assignee: string;
}

export interface ImportResult {
  created: number;
  skipped_duplicates: number;
}

/** row 為 0 代表整個檔案的問題（格式、版本），否則是第幾筆。 */
export interface RowError {
  row: number;
  message: string;
}

/** 時間軸需要的最少欄位。 */
export type TimelineEvent = Pick<EventRecord, 'id' | 'user_id' | 'event_date' | 'what'>;
export type TimelineUser = Member;

/** 管理者才讀得到的帳號資料，含 email。只在管理者的帳號管理畫面使用。 */
/** 管理者重設密碼的結果。password 是系統產生的新密碼，只會出現這一次；管理者自己指定時為 null。recorded=false 表示密碼已改但稽核紀錄沒寫成。 */
export interface PasswordReset {
  password: string | null;
  recorded: boolean;
}

/** 管理者建立帳號的結果。password 是系統產生的初始密碼，只會出現這一次，畫面不可保存；管理者自己指定密碼時為 null。 */
export interface CreatedAccount {
  id: string;
  email: string;
  password: string | null;
  /** false：帳號已建立但還是待核准（到帳號清單手動核准即可）。 */
  approved: boolean;
}

export interface AdminAccount {
  id: string;
  display_name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  created_at: string;
  /** 帳號被移除（匿名化）的時間；null 表示還在。移除後 email 是占位值。 */
  removed_at: string | null;
}

/** 稽核紀錄（只有管理者讀得到）。detail 不含事件內文與 email。 */
export interface AuditEntry {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  detail: unknown;
}

/** 新增或修改固定類別。 */
export interface CategoryInput {
  name: string;
  color: string;
  sort_order: number;
  is_active: boolean;
}
