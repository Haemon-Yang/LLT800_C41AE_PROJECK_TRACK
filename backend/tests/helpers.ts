// 測試輔助：以各種身分在真實資料庫上執行，套用真實的 RLS 與權限。
//
// 做法：以資料庫擁有者連線，在交易內用 SET LOCAL ROLE 切成 anon 或 authenticated，
// 並設定 request.jwt.claims，Supabase 的 auth.uid() 就是讀這個。
// 這與 API 收到請求時資料庫看到的狀態相同，所以政策、欄位權限、觸發器都是真的。
// 每個測試結束都 ROLLBACK，不留資料。連線字串與錯誤訊息不輸出到 log。

import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export function loadEnv(): void {
  try {
    process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
  } catch {
    // 沒有 .env 時，改用環境變數本身。
  }
}

export async function connect(): Promise<pg.Client> {
  loadEnv();
  const connectionString = process.env.SUPABASE_DIRECT_CONNECTION_STRING;
  if (!connectionString) throw new Error('SUPABASE_DIRECT_CONNECTION_STRING 未設定（見 .env.example）');
  // 只連自己的測試專案；不驗證憑證鏈，僅供測試使用。
  const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();
  return client;
}

let savepointCounter = 0;

/** 以指定身分執行。成功時保留寫入；失敗時回到執行前並重新拋出。who 為 'anon' 或使用者 id。 */
export async function as<T>(c: pg.Client, who: string, fn: () => Promise<T>): Promise<T> {
  const sp = `sp_${++savepointCounter}`;
  await c.query(`savepoint ${sp}`);
  try {
    if (who === 'anon') {
      await c.query(`select set_config('request.jwt.claims', '', true)`);
      await c.query('set local role anon');
    } else {
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: who, role: 'authenticated' }),
      ]);
      await c.query('set local role authenticated');
    }
    const result = await fn();
    await c.query('reset role');
    await c.query(`select set_config('request.jwt.claims', '', true)`);
    await c.query(`release savepoint ${sp}`);
    return result;
  } catch (error) {
    await c.query(`rollback to savepoint ${sp}`);
    await c.query(`release savepoint ${sp}`);
    throw error;
  }
}

export interface Failure {
  code: string | undefined;
  message: string;
  detail: string | undefined;
}

/** 預期失敗：回傳錯誤的 SQLSTATE 與訊息。若竟然成功就讓測試失敗。 */
export async function fails(promise: Promise<unknown>): Promise<Failure> {
  let failure: Failure | null = null;
  try {
    await promise;
  } catch (error) {
    const e = error as { code?: string; message?: string; detail?: string };
    failure = { code: e.code, message: e.message ?? '', detail: e.detail };
  }
  if (failure === null) throw new Error('預期失敗，但動作成功了');
  return failure;
}

export interface World {
  admin: string;
  admin2: string;
  alice: string;
  bob: string;
  pending: string;
  disabled: string;
  /** alice、bob、admin、admin2 的 project。 */
  project: string;
  /** 只有 alice 的 project，bob 不是成員。 */
  otherProject: string;
  /** project 的啟用中類別。 */
  category: string;
  /** project 的已停用類別。 */
  inactiveCategory: string;
  /** otherProject 的類別（project 的事件不能用）。 */
  otherCategory: string;
}

async function addUser(c: pg.Client, name: string): Promise<string> {
  const id = randomUUID();
  await c.query(
    `insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                             raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
     values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(),
             '{}'::jsonb, '{}'::jsonb, now(), now())`,
    [id, `${name}-${id.slice(0, 8)}@example.test`],
  );
  return id;
}

/** 在目前交易內建立測試用的使用者、project、類別。呼叫前要先 BEGIN。 */
export async function createWorld(c: pg.Client): Promise<World> {
  const admin = await addUser(c, 'admin');
  const admin2 = await addUser(c, 'admin2');
  const alice = await addUser(c, 'alice');
  const bob = await addUser(c, 'bob');
  const pending = await addUser(c, 'pending');
  const disabled = await addUser(c, 'disabled');

  // 登入帳號建立後，觸發器自動建立 profiles（待核准）。以下用擁有者身分設定狀態。
  await c.query(`update public.profiles set status = 'approved', role = 'admin' where id = any ($1::uuid[])`, [[admin, admin2]]);
  await c.query(`update public.profiles set status = 'approved' where id = any ($1::uuid[])`, [[alice, bob, disabled]]);
  await c.query(`update public.profiles set status = 'disabled' where id = $1`, [disabled]);
  // 測試資料庫裡若已有別的管理者，降成成員，讓「最後一位管理者」的測試只看測試資料。交易結束會回復。
  await c.query(`update public.profiles set role = 'member' where role = 'admin' and id <> all ($1::uuid[])`, [[admin, admin2]]);

  const project = (await c.query<{ id: string }>(`insert into public.projects (name) values ($1) returning id`, [`t-${randomUUID()}`])).rows[0]!.id;
  const otherProject = (await c.query<{ id: string }>(`insert into public.projects (name) values ($1) returning id`, [`t-${randomUUID()}`])).rows[0]!.id;
  await c.query(`insert into public.project_members (project_id, user_id) select $1, unnest($2::uuid[])`, [project, [admin, admin2, alice, bob, disabled]]);
  await c.query(`insert into public.project_members (project_id, user_id) values ($1, $2)`, [otherProject, alice]);
  // pending 也加進 project：證明即使是成員，未核准也讀不到。
  await c.query(`insert into public.project_members (project_id, user_id) values ($1, $2)`, [project, pending]);

  const category = (await c.query<{ id: string }>(`insert into public.categories (project_id, name, color) values ($1, $2, '#0e7c86') returning id`, [project, `c-${randomUUID()}`])).rows[0]!.id;
  const inactiveCategory = (await c.query<{ id: string }>(`insert into public.categories (project_id, name, color, is_active) values ($1, $2, '#8c8c8c', false) returning id`, [project, `c-${randomUUID()}`])).rows[0]!.id;
  const otherCategory = (await c.query<{ id: string }>(`insert into public.categories (project_id, name, color) values ($1, $2, '#a05a00') returning id`, [otherProject, `c-${randomUUID()}`])).rows[0]!.id;

  return { admin, admin2, alice, bob, pending, disabled, project, otherProject, category, inactiveCategory, otherCategory };
}

export interface EventOverrides {
  date?: string;
  title?: string;
  what?: string;
  result?: string;
  motivation?: string;
  categoryId?: string | null;
  custom?: string | null;
  tags?: string[];
  /** 期限（可為空）、兩種狀態、連結；不給就用預設（無期限、done、closed、無連結）。 */
  due?: string | null;
  basic?: string;
  agile?: string;
  links?: unknown[];
  /** 使用者本機的今天（YYYY-MM-DD）；不給就用資料庫的 UTC 今天。 */
  today?: string;
}

export interface EventJson {
  id: string;
  project_id: string;
  user_id: string;
  event_date: string;
  title: string;
  what: string;
  result: string;
  motivation: string;
  category_id: string | null;
  category_custom: string | null;
  revision: number;
  deleted_at: string | null;
  tag_ids: string[];
  due_date: string | null;
  status_basic: string;
  status_agile: string;
  links: { url: string; title?: string }[];
  assignee_id: string | null;
  assigned_date: string | null;
  full_control: boolean;
}

export async function createEvent(c: pg.Client, who: string, project: string, o: EventOverrides = {}): Promise<EventJson> {
  const r = await as(c, who, () =>
    c.query<{ e: EventJson }>(
      `select public.create_event($1::uuid, $2::date, $3, $4, $5, $6::uuid, $7, $8::text[], $9::date, $10, $11, $12::jsonb, $13::date, $14) as e`,
      [project, o.date ?? '2020-01-02', o.what ?? '做了什麼', o.result ?? '', o.motivation ?? '', o.categoryId ?? null, o.custom ?? null, o.tags ?? [], o.due ?? null, o.basic ?? 'done', o.agile ?? 'closed', JSON.stringify(o.links ?? []), o.today ?? null, o.title ?? ''],
    ),
  );
  return r.rows[0]!.e;
}

export async function updateEvent(c: pg.Client, who: string, id: string, revision: number, o: EventOverrides = {}): Promise<EventJson> {
  const r = await as(c, who, () =>
    c.query<{ e: EventJson }>(
      `select public.update_event($1::uuid, $2::int, $3::date, $4, $5, $6, $7::uuid, $8, $9::text[], $10::date, $11, $12, $13::jsonb, $14::date, $15) as e`,
      [id, revision, o.date ?? '2020-01-02', o.what ?? '做了什麼', o.result ?? '', o.motivation ?? '', o.categoryId ?? null, o.custom ?? null, o.tags ?? [], o.due ?? null, o.basic ?? 'done', o.agile ?? 'closed', JSON.stringify(o.links ?? []), o.today ?? null, o.title ?? null],
    ),
  );
  return r.rows[0]!.e;
}

/** 以資料庫擁有者身分執行單一敘述。失敗時只回復這一句，交易仍可繼續（供預期失敗的測試使用）。 */
export async function owner<T extends pg.QueryResultRow = pg.QueryResultRow>(
  c: pg.Client,
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  const sp = `sp_${++savepointCounter}`;
  await c.query(`savepoint ${sp}`);
  try {
    const result = await c.query<T>(text, params);
    await c.query(`release savepoint ${sp}`);
    return result;
  } catch (error) {
    await c.query(`rollback to savepoint ${sp}`);
    await c.query(`release savepoint ${sp}`);
    throw error;
  }
}
