import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { buildCsp } from './src/lib/csp';

// 部署位置不寫死：base path 由建置時的環境變數 VITE_BASE_PATH 提供（見 docs/project_rules.md）。
// Supabase 的網址與公開金鑰從專案根目錄的 .env（或 CI 的環境變數）讀入。
// 只挑這兩個名稱：同一個 .env 裡還有資料庫連線字串，絕不能進前端的建置結果。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const root = loadEnv(mode, '..', ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']);
  return {
    base: env.VITE_BASE_PATH ?? '/',
    plugins: [
      react(),
      {
        // 只在正式建置加入 CSP；開發伺服器需要行內腳本，不套用。
        name: 'csp-meta',
        apply: 'build',
        transformIndexHtml: () => [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp(root.SUPABASE_URL) },
            injectTo: 'head-prepend',
          },
        ],
      },
    ],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(root.SUPABASE_URL ?? ''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(root.SUPABASE_PUBLISHABLE_KEY ?? ''),
    },
  };
});
