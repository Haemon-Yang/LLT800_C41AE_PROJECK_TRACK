// 把 backend/config/settings.json 同步到資料庫的 private.app_settings。
//   node tools/config.mjs        檢查並寫入
// 值由資料庫強制執行（函式讀 private.app_settings）；這個檔案是唯一要改的地方，改完再執行一次。
// 連線字串從根目錄 .env 讀取，不印出。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// 每個設定的名稱與可接受的整數範圍。檔案裡出現別的名稱就拒絕，避免打錯字被悄悄忽略。
const RULES = {
  import_max_rows: { min: 1, max: 10000 },
  future_days_allowed: { min: 0, max: 7 },
};

// 清單型設定：JSON 用字串陣列，寫入資料庫時以逗號連接。
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const LIST_RULES = ['signup_email_domains'];

export function validate(settings) {
  const problems = [];
  for (const key of Object.keys(settings)) {
    if (!(key in RULES) && !LIST_RULES.includes(key)) problems.push(`不認得的設定：${key}`);
  }
  for (const key of LIST_RULES) {
    const value = settings[key];
    if (!Array.isArray(value) || value.length === 0 || value.length > 20 || !value.every((d) => typeof d === 'string' && DOMAIN.test(d))) {
      problems.push(`${key} 必須是 1 到 20 個小寫網域（例如 example.com）的陣列`);
    }
  }
  for (const [key, { min, max }] of Object.entries(RULES)) {
    const value = settings[key];
    if (!Number.isInteger(value) || value < min || value > max) {
      problems.push(`${key} 必須是 ${min} 到 ${max} 的整數`);
    }
  }
  return problems;
}

async function main() {
  process.loadEnvFile(fileURLToPath(new URL(`../../${/^\.env(\.[\w-]+)?$/.test(process.env.ENV_FILE ?? '') ? process.env.ENV_FILE : '.env'}`, import.meta.url)));  // ENV_FILE=.env.prod 可改讀別的環境檔（只接受 .env 或 .env.<名稱>）
  const url = process.env.SUPABASE_DIRECT_CONNECTION_STRING;
  if (!url) {
    console.error('SUPABASE_DIRECT_CONNECTION_STRING 未設定（見 .env.example）');
    process.exit(1);
  }
  const settings = JSON.parse(readFileSync(new URL('../config/settings.json', import.meta.url), 'utf8'));
  const problems = validate(settings);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('begin');
    for (const [key, value] of Object.entries(settings)) {
      await client.query(
        `insert into private.app_settings (key, value) values ($1, $2)
         on conflict (key) do update set value = excluded.value`,
        [key, Array.isArray(value) ? value.join(',') : String(value)],
      );
    }
    await client.query('commit');
    console.log('已同步設定：' + Object.entries(settings).map(([k, v]) => `${k}=${v}`).join(', '));
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error.message ?? error).split(process.env.SUPABASE_DIRECT_CONNECTION_STRING ?? '\u0000').join('<url>'));
    process.exit(1);
  });
}
