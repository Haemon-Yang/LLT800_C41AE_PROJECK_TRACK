// 維運用小工具：部署所有 Edge Function（supabase/functions 下的 create-user、reset-password、remove-account）。
//   node tools/fn.mjs deploy    部署 supabase/functions 下全部函式
//
// 需要根目錄 .env 的 SUPABASE_URL（取專案 ref）與 SUPABASE_ACCESS_TOKEN
// （Supabase 帳號的 access token，Account > Access Tokens 產生）。token 只放本機 .env，
// 不進 repo、不貼到聊天或 log；這個工具不會印出它。
// 沒有 Docker：用 --use-api 由 Supabase 伺服器端打包。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL(`../../${/^\.env(\.[\w-]+)?$/.test(process.env.ENV_FILE ?? '') ? process.env.ENV_FILE : '.env'}`, import.meta.url)));  // ENV_FILE=.env.prod 可改讀別的環境檔（只接受 .env 或 .env.<名稱>）
const token = process.env.SUPABASE_ACCESS_TOKEN;
const projectUrl = process.env.SUPABASE_URL ?? '';
if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN 未設定（見 .env.example）');
  process.exit(1);
}
const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(projectUrl)?.[1];
if (!ref) {
  console.error('SUPABASE_URL 格式不符，無法取得專案 ref');
  process.exit(1);
}
if (process.argv[2] !== 'deploy') {
  console.error('用法：node tools/fn.mjs deploy');
  process.exit(1);
}

const hide = (text) => (text ?? '').split(token).join('<token>');
const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['supabase', 'functions', 'deploy', '--project-ref', ref, '--use-api', '--yes'],
  {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
  },
);
process.stdout.write(hide(result.stdout));
process.stderr.write(hide(result.stderr));
process.exit(result.status ?? 1);
