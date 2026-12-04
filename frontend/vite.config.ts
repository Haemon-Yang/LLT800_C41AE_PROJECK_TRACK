import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// 部署位置不寫死：base path 由建置時的環境變數 VITE_BASE_PATH 提供（見 docs/project_rules.md）。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  return {
    base: env.VITE_BASE_PATH ?? '/',
    plugins: [react()],
  };
});
