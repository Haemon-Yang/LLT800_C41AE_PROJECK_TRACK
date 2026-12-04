// Supabase 連線。前端只有專案網址與公開的 publishable key（舊稱 anon key），沒有任何高權限金鑰。
// 兩個值由建置時的環境變數提供（vite.config.ts 從 SUPABASE_URL、SUPABASE_PUBLISHABLE_KEY 讀入），
// 換部署位置或專案只改環境變數，不改程式。

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export type Client = SupabaseClient<Database>;

export function createSupabaseClient(): Client {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('缺少 Supabase 設定');
  return createClient<Database>(url, key, {
    auth: {
      // 「記住登入」是保留 session，不是儲存密碼。
      persistSession: true,
      autoRefreshToken: true,
      // 沒有路由，不從網址解析登入資訊（也避免 token 出現在網址）。
      detectSessionInUrl: false,
    },
  });
}
