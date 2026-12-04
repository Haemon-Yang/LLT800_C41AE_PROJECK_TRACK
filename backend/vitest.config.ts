import { defineConfig } from 'vitest/config';

// 這些測試連到測試用的 Supabase 專案（連線字串在專案根目錄的 .env，不進版本庫）。
// 每個測試在一個交易內建立自己的測試資料，結束時 ROLLBACK，資料庫不留任何東西。
// 同一個資料庫、同一條連線，不平行執行。
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
