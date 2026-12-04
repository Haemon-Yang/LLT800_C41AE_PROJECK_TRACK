import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setApi } from './api';
import { createSupabaseClient } from './api/client';
import { createSupabaseApi } from './api/supabase';
import { Root } from './Root';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
const reactRoot = createRoot(root);

try {
  const client = createSupabaseClient();
  setApi(createSupabaseApi(client));
  reactRoot.render(
    <StrictMode>
      <Root client={client} />
    </StrictMode>,
  );
} catch {
  // 設定缺失時顯示通用說明，不顯示內部錯誤細節。
  reactRoot.render(
    <main>
      <h1>無法啟動</h1>
      <p>資料服務設定不完整，請聯絡管理者。</p>
    </main>,
  );
}
