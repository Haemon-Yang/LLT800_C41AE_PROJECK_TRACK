// 維運用小工具：從根目錄 .env 讀連線字串，執行 Supabase CLI。連線字串不印出、不寫入檔案。
//   node tools/db.mjs push    套用 supabase/migrations 內尚未套用的遷移檔
//   node tools/db.mjs types   由資料庫結構產生前端型別 ../frontend/src/api/database.types.ts
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL(`../../${/^\.env(\.[\w-]+)?$/.test(process.env.ENV_FILE ?? '') ? process.env.ENV_FILE : '.env'}`, import.meta.url)));  // ENV_FILE=.env.prod 可改讀別的環境檔（只接受 .env 或 .env.<名稱>）
const url = process.env.SUPABASE_DIRECT_CONNECTION_STRING;
if (!url) {
  console.error('SUPABASE_DIRECT_CONNECTION_STRING 未設定（見 .env.example）');
  process.exit(1);
}

const commands = {
  push: ['db', 'push', '--db-url', url, '--yes'],
  types: ['gen', 'types', 'typescript', '--db-url', url, '--schema', 'public'],
};
const name = process.argv[2] ?? '';
const args = commands[name];
if (!args) {
  console.error('用法：node tools/db.mjs push | types');
  process.exit(1);
}

const hide = (text) => (text ?? '').split(url).join('<url>');
const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['supabase', ...args], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
process.stderr.write(hide(result.stderr));
if (result.status !== 0) {
  process.stderr.write(hide(result.stdout));
  process.exit(result.status ?? 1);
}
if (name === 'types') {
  const target = fileURLToPath(new URL('../../frontend/src/api/database.types.ts', import.meta.url));
  writeFileSync(target, hide(result.stdout));
  console.log('已更新 frontend/src/api/database.types.ts');
} else {
  console.log(hide(result.stdout));
}
