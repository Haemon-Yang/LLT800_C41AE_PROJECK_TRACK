// Supabase 實作：唯一碰資料庫的地方。權限由資料庫（RLS、欄位權限、觸發器、函式）強制，
// 這裡只負責呼叫與把結果、錯誤轉成畫面用的形狀。
//
// 錯誤對照（遷移檔 02 的約定）：
//   PB403 / 42501 → forbidden　PB404 → not_found　PB409 version_conflict → version_conflict
//   PB422 → validation（message 是欄位鍵，匯入時 details 是逐列錯誤 JSON）　沒有錯誤碼 → 網路問題

import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import type { Api } from '.';
import { ApiError, createFailureMessage, removeFailureMessage, resetFailureMessage, validationMessage } from './errors';
import type { Client } from './client';
import { todayLocal } from '../lib/dates';
import type { Json } from './database.types';
import type {
  EventRow,
  AdminAccount,
  AuditEntry,
  AdminProject,
  Category,
  CategoryInput,
  Role,
  EventInput,
  EventQuery,
  EventRecord,
  EventRevision,
  EventSnapshot,
  ImportResult,
  ImportRow,
  Member,
  Profile,
  Project,
  RowError,
  Tag,
} from '../types';

interface DbError {
  code?: string;
  message?: string;
  details?: string | null;
}

/** 資料庫與網路的錯誤一律轉成 ApiError，原始訊息不往外傳。 */
export function toApiError(error: DbError): ApiError {
  const code = error.code ?? '';
  const message = error.message ?? '';
  switch (code) {
    case 'PB403':
    case '42501':
      return new ApiError('forbidden', message);
    case 'PB404':
      return new ApiError('not_found', message);
    case 'PB409':
      return message === 'version_conflict'
        ? new ApiError('version_conflict', message)
        : new ApiError('forbidden', message);
    case 'PB422':
      return new ApiError('validation', validationMessage(message), parseRowErrors(error.details));
    case '23505':
      return new ApiError('validation', '名稱已經存在');
    case '23503':
      return new ApiError('validation', '這筆資料還被其他資料使用中');
    case '':
      return new ApiError('network', message);
    default:
      return new ApiError('unexpected', message);
  }
}

/**
 * 伺服器端函式 create-user 的失敗轉成 ApiError。只讀分類碼，不往外傳原始訊息。
 * 呼叫者一定是管理者（否則是 401／403），所以可以顯示具體原因；登入與註冊畫面不可以這樣做。
 */
export async function toFunctionError(error: unknown, describe: (body: unknown) => string = createFailureMessage): Promise<ApiError> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context instanceof Response ? error.context : null;
    const status = response?.status ?? 0;
    if (status === 401 || status === 403) return new ApiError('forbidden', '');
    if (status === 404) return new ApiError('not_found', '');
    if (status === 422) {
      let body: unknown = null;
      try {
        body = await response?.clone().json();
      } catch {
        body = null;
      }
      return new ApiError('validation', describe(body));
    }
    return new ApiError('unexpected', '');
  }
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) return new ApiError('network', '');
  return new ApiError('unexpected', '');
}

function parseRowErrors(details: string | null | undefined): RowError[] {
  if (!details) return [];
  try {
    const parsed: unknown = JSON.parse(details);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): RowError[] => {
      if (typeof item !== 'object' || item === null) return [];
      const { row, message } = item as { row?: unknown; message?: unknown };
      if (typeof row !== 'number' || typeof message !== 'string') return [];
      return [{ row, message: validationMessage(message) }];
    });
  } catch {
    return [];
  }
}

/** supabase-js 的 { data, error } 轉成「成功回傳資料、失敗丟 ApiError」。 */
function unwrap<T>(result: { data: T | null; error: DbError | null }): T {
  if (result.error) throw toApiError(result.error);
  if (result.data === null) throw new ApiError('unexpected', 'empty response');
  return result.data;
}

/** 呼叫失敗時 supabase-js 可能直接丟出（例如連不上），一樣轉成 ApiError。 */
async function guard<T>(run: () => PromiseLike<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('network', error instanceof Error ? error.message : '');
  }
}

/** 函式參數的型別不含 null，但資料庫的可為空參數接受 JSON null。集中在這裡轉型。 */
function nullable<T>(value: T | null): T {
  return value as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 函式回傳的事件是 jsonb（events 欄位加 tag_ids）。只檢查會用到的關鍵欄位，形狀不對就視為未預期的錯誤。 */
function toEventRecord(json: Json): EventRecord {
  if (!isRecord(json) || typeof json.id !== 'string' || typeof json.revision !== 'number' || !Array.isArray(json.tag_ids)) {
    throw new ApiError('unexpected', 'bad event shape');
  }
  return json as unknown as EventRecord;
}

function toTag(json: Json): Tag {
  if (!isRecord(json) || typeof json.id !== 'string' || typeof json.project_id !== 'string' || typeof json.name !== 'string') {
    throw new ApiError('unexpected', 'bad tag shape');
  }
  return { id: json.id, project_id: json.project_id, name: json.name };
}

function toImportResult(json: Json): ImportResult {
  if (!isRecord(json) || typeof json.created !== 'number' || typeof json.skipped_duplicates !== 'number') {
    throw new ApiError('unexpected', 'bad import result shape');
  }
  return { created: json.created, skipped_duplicates: json.skipped_duplicates };
}

/** PostgREST 單次最多回傳固定筆數（預設 1000），超過會被截斷而不報錯，所以分頁讀完。 */
const PAGE_SIZE = 1000;

export function createSupabaseApi(client: Client): Api {
  async function currentUserId(): Promise<string> {
    const { data, error } = await client.auth.getSession();
    if (error) throw toApiError({ code: '', message: error.message });
    const id = data.session?.user.id;
    if (!id) throw new ApiError('forbidden', 'no session');
    return id;
  }

  return {
    getAccountStatus: () =>
      guard(async () => {
        const id = await currentUserId();
        const { data, error } = await client.from('profiles').select('status').eq('id', id).maybeSingle();
        if (error) throw toApiError(error);
        // 不認得的值一律當作無法使用（寧可擋掉）。
        return data?.status === 'approved' || data?.status === 'pending' ? data.status : 'disabled';
      }),

    adminListAccounts: () =>
      guard(async () => {
        const rows = unwrap(await client.from('profiles').select('id, display_name, email, role, status, created_at, removed_at'));
        return rows as AdminAccount[];
      }),

    adminSetAccountStatus: (userId, status) =>
      guard(async () => {
        const { error } = await client.rpc('admin_set_account_status', { p_user_id: userId, p_status: status });
        if (error) throw toApiError(error);
      }),

    adminCreateAccount: (email, displayName, password) =>
      guard(async () => {
        const { data, error } = await client.functions.invoke('create-user', {
          body: { email, display_name: displayName, password },
        });
        if (error) throw await toFunctionError(error);
        if (
          !isRecord(data) ||
          typeof data.id !== 'string' ||
          typeof data.email !== 'string' ||
          !(typeof data.password === 'string' || data.password === null) ||
          typeof data.approved !== 'boolean'
        ) {
          throw new ApiError('unexpected', 'bad response');
        }
        return { id: data.id, email: data.email, password: data.password, approved: data.approved };
      }),

    adminResetPassword: (userId, password) =>
      guard(async () => {
        const { data, error } = await client.functions.invoke('reset-password', {
          body: { user_id: userId, password },
        });
        if (error) throw await toFunctionError(error, resetFailureMessage);
        if (!isRecord(data) || !(typeof data.password === 'string' || data.password === null) || typeof data.recorded !== 'boolean') {
          throw new ApiError('unexpected', 'bad response');
        }
        return { password: data.password, recorded: data.recorded };
      }),

    adminRemoveAccount: (userId) =>
      guard(async () => {
        const { data, error } = await client.functions.invoke('remove-account', { body: { user_id: userId } });
        if (error) throw await toFunctionError(error, removeFailureMessage);
        if (!isRecord(data) || data.removed !== true) throw new ApiError('unexpected', 'bad response');
      }),

    adminSetRole: (userId, role: Role) =>
      guard(async () => {
        const { error } = await client.rpc('admin_set_role', { p_user_id: userId, p_role: role });
        if (error) throw toApiError(error);
      }),

    adminListProjects: () =>
      guard(async () => {
        const rows = unwrap(await client.from('projects').select('id, name, archived_at').order('name'));
        return rows.map((p): AdminProject => ({ id: p.id, name: p.name, archived: p.archived_at !== null }));
      }),

    adminSetProjectArchived: (projectId, archived) =>
      guard(async () => {
        const { error } = await client.rpc('admin_set_project_archived', { p_project_id: projectId, p_archived: archived });
        if (error) throw toApiError(error);
      }),

    adminDeleteProject: (projectId) =>
      guard(async () => {
        const { error } = await client.rpc('admin_delete_project', { p_project_id: projectId });
        if (error) throw toApiError(error);
      }),

    adminCreateProject: (name) =>
      guard(async () => {
        const { data, error } = await client.rpc('admin_create_project', { p_name: name.trim() });
        if (error) throw toApiError(error);
        return data;
      }),

    adminListProjectMembers: (projectId) =>
      guard(async () => {
        const rows = unwrap(await client.from('project_members').select('user_id').eq('project_id', projectId));
        return rows.map((r) => r.user_id);
      }),

    adminListProjectLeads: (projectId) =>
      guard(async () => {
        const rows = unwrap(
          await client.from('project_members').select('user_id').eq('project_id', projectId).eq('is_lead', true),
        );
        return rows.map((r) => r.user_id);
      }),

    adminSetProjectLead: (projectId, userId, isLead) =>
      guard(async () => {
        const { error } = await client.rpc('admin_set_project_lead', {
          p_project_id: projectId,
          p_user_id: userId,
          p_is_lead: isLead,
        });
        if (error) throw toApiError(error);
      }),

    adminAddProjectMember: (projectId, userId) =>
      guard(async () => {
        const { error } = await client.rpc('admin_add_project_member', { p_project_id: projectId, p_user_id: userId });
        if (error) throw toApiError(error);
      }),

    adminRemoveProjectMember: (projectId, userId) =>
      guard(async () => {
        const { error } = await client.rpc('admin_remove_project_member', { p_project_id: projectId, p_user_id: userId });
        if (error) throw toApiError(error);
      }),

    adminListAudit: (limit) =>
      guard(async () => {
        const rows = unwrap(
          await client
            .from('audit_log')
            .select('id, occurred_at, actor_id, action, target_type, target_id, detail')
            .order('id', { ascending: false })
            .limit(limit),
        );
        return rows as AuditEntry[];
      }),

    updateDisplayName: (name) =>
      guard(async () => {
        const id = await currentUserId();
        // 沒有符合的列（例如帳號已被停用）時 data 是空陣列，視為無權限，不假裝成功。
        const { data, error } = await client.from('profiles').update({ display_name: name.trim() }).eq('id', id).select('id');
        if (error) throw toApiError(error);
        if (data.length === 0) throw new ApiError('forbidden', 'no row updated');
      }),

    getCurrentUser: () =>
      guard(async () => {
        const id = await currentUserId();
        const { data, error } = await client
          .from('profiles')
          .select('id, display_name, role, status')
          .eq('id', id)
          .maybeSingle();
        if (error) throw toApiError(error);
        // 已停用的人讀不到自己的 profile（資料庫回空），待核准的讀得到但還不能用。兩者都視為帳號無法使用。
        if (data === null || data.status !== 'approved') throw new ApiError('forbidden', '帳號無法使用');
        return data as Profile;
      }),

    listMyProjects: () =>
      guard(async () => {
        const id = await currentUserId();
        const rows = unwrap(
          await client.from('project_members').select('projects(id, name, archived_at)').eq('user_id', id),
        );
        const projects: Project[] = rows.flatMap((row) => {
          const p = row.projects;
          // 已封存的 project 不列出（管理者的 RLS 看得到它，所以要在這裡排除）。
          return p && !Array.isArray(p) && p.archived_at === null ? [{ id: p.id, name: p.name }] : [];
        });
        return projects.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      }),

    listUsers: (projectId) =>
      guard(async () => {
        const rows = unwrap(await client.rpc('list_project_members', { p_project_id: projectId }));
        return rows.map((r): Member => ({
          id: r.id,
          // 已移除的人：名字保留，後面標註，事件上才知道他已不在。
          display_name: r.is_removed ? `${r.display_name}（已移除）` : r.display_name,
          is_lead: r.is_lead,
          is_removed: r.is_removed,
        }));
      }),

    listCategories: (projectId) =>
      guard(async () => {
        const rows = unwrap(
          await client
            .from('categories')
            .select('id, name, color, sort_order, is_active')
            .eq('project_id', projectId)
            .order('sort_order')
            .order('name'),
        );
        return rows as Category[];
      }),

    createCategory: (projectId: string, input: CategoryInput) =>
      guard(async () => {
        const { error } = await client.from('categories').insert({ ...input, project_id: projectId, name: input.name.trim() });
        if (error) throw toApiError(error);
      }),

    updateCategory: (id, input) =>
      guard(async () => {
        const patch = input.name === undefined ? input : { ...input, name: input.name.trim() };
        const { data, error } = await client.from('categories').update(patch).eq('id', id).select('id');
        if (error) throw toApiError(error);
        if (data.length === 0) throw new ApiError('forbidden', 'no row updated');
      }),

    listTags: (projectId) =>
      guard(async () => {
        const rows = unwrap(await client.from('tags').select('id, project_id, name').eq('project_id', projectId).order('name'));
        return rows as Tag[];
      }),

    createTag: (projectId, name) =>
      guard(async () => toTag(unwrap(await client.rpc('create_tag', { p_project_id: projectId, p_name: name })))),

    renameTag: (id, name) =>
      guard(async () => toTag(unwrap(await client.rpc('rename_tag', { p_tag_id: id, p_name: name })))),

    deleteTag: (id) =>
      guard(async () => {
        const json = unwrap(await client.rpc('delete_tag', { p_tag_id: id }));
        const removed = isRecord(json) ? json.removed_from_events : undefined;
        if (typeof removed !== 'number') throw new ApiError('unexpected', 'bad delete_tag result');
        return { removed_from_events: removed };
      }),

    listEvents: (query: EventQuery) =>
      guard(async () => {
        const events: EventRecord[] = [];
        for (let offset = 0; ; offset += PAGE_SIZE) {
          let request = client
            .from('events')
            .select('*, event_tags(tag_id)')
            .eq('project_id', query.project_id)
            .gte('event_date', query.from)
            .lte('event_date', query.to);
          // 別人已刪除的事件資料庫本來就不給；自己已刪除的，只在要求時才取回。
          if (!query.include_own_deleted) request = request.is('deleted_at', null);
          const rows = unwrap(
            await request.order('event_date').order('id').range(offset, offset + PAGE_SIZE - 1),
          );
          for (const { event_tags, ...event } of rows) {
            events.push({ ...(event as unknown as EventRow), tag_ids: event_tags.map((t) => t.tag_id) });
          }
          if (rows.length < PAGE_SIZE) break;
        }
        return events;
      }),

    createEvent: (projectId, input: EventInput) =>
      guard(async () =>
        toEventRecord(
          unwrap(
            await client.rpc('create_event', {
              p_project_id: projectId,
              p_event_date: input.event_date,
              p_title: input.title,
              p_what: input.what,
              p_result: input.result,
              p_motivation: input.motivation,
              p_category_id: nullable(input.category_id),
              p_category_custom: nullable(input.category_custom),
              p_tag_names: input.tag_names,
              p_due_date: nullable(input.due_date),
              p_status_basic: input.status_basic,
              p_status_agile: input.status_agile,
              p_links: input.links as unknown as Json,
              p_today: todayLocal(),
            }),
          ),
        ),
      ),

    updateEvent: (id, expectedRevision, input: EventInput) =>
      guard(async () =>
        toEventRecord(
          unwrap(
            await client.rpc('update_event', {
              p_event_id: id,
              p_expected_revision: expectedRevision,
              p_event_date: input.event_date,
              p_title: input.title,
              p_what: input.what,
              p_result: input.result,
              p_motivation: input.motivation,
              p_category_id: nullable(input.category_id),
              p_category_custom: nullable(input.category_custom),
              p_tag_names: input.tag_names,
              p_due_date: nullable(input.due_date),
              p_status_basic: input.status_basic,
              p_status_agile: input.status_agile,
              p_links: input.links as unknown as Json,
              p_today: todayLocal(),
            }),
          ),
        ),
      ),

    assignEvent: (projectId, assigneeId, input: EventInput) =>
      guard(async () =>
        toEventRecord(
          unwrap(
            await client.rpc('assign_event', {
              p_project_id: projectId,
              p_assignee_id: assigneeId,
              p_event_date: input.event_date,
              p_title: input.title,
              p_what: input.what,
              p_result: input.result,
              p_motivation: input.motivation,
              p_category_id: nullable(input.category_id),
              p_category_custom: nullable(input.category_custom),
              p_tag_names: input.tag_names,
              p_due_date: nullable(input.due_date),
              p_status_basic: input.status_basic,
              p_status_agile: input.status_agile,
              p_links: input.links as unknown as Json,
              p_today: todayLocal(),
            }),
          ),
        ),
      ),

    reassignEvent: (id, expectedRevision, assigneeId) =>
      guard(async () =>
        toEventRecord(
          unwrap(
            await client.rpc('reassign_event', {
              p_event_id: id,
              p_expected_revision: expectedRevision,
              p_assignee_id: assigneeId,
              p_today: todayLocal(),
            }),
          ),
        ),
      ),

    setEventFullControl: (id, expectedRevision, on) =>
      guard(async () =>
        toEventRecord(
          unwrap(await client.rpc('set_event_full_control', { p_event_id: id, p_expected_revision: expectedRevision, p_on: on })),
        ),
      ),

    setBasicStatus: (id, expectedRevision, status) =>
      guard(async () =>
        toEventRecord(
          unwrap(await client.rpc('set_basic_status', { p_event_id: id, p_expected_revision: expectedRevision, p_status: status })),
        ),
      ),

    deleteEvent: (id, expectedRevision) =>
      guard(async () =>
        toEventRecord(unwrap(await client.rpc('delete_event', { p_event_id: id, p_expected_revision: expectedRevision }))),
      ),

    restoreEvent: (id, expectedRevision) =>
      guard(async () =>
        toEventRecord(unwrap(await client.rpc('restore_event', { p_event_id: id, p_expected_revision: expectedRevision }))),
      ),

    listRevisions: (eventId): Promise<EventRevision[]> =>
      guard(async () => {
        const rows = unwrap(
          await client.from('event_revisions').select('*').eq('event_id', eventId).order('revision', { ascending: false }),
        );
        if (rows.length === 0) throw new ApiError('not_found', 'no revisions');
        return rows.map(
          (r): EventRevision => ({
            id: r.id,
            event_id: r.event_id,
            revision: r.revision,
            change_type: r.change_type as EventRevision['change_type'],
            changed_at: r.changed_at,
            changed_by: r.changed_by ?? '',
            snapshot: r.snapshot as unknown as EventSnapshot,
          }),
        );
      }),

    importEvents: (projectId, rows: readonly ImportRow[]) =>
      guard(async () =>
        toImportResult(unwrap(await client.rpc('import_events', { p_project_id: projectId, p_rows: rows as unknown as Json, p_today: todayLocal() }))),
      ),
  };
}
