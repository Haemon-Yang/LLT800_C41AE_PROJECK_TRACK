import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initApi } from './api';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
const reactRoot = createRoot(root);

initApi().then(
  (dev) => {
    reactRoot.render(
      <StrictMode>
        <App dev={dev} />
      </StrictMode>,
    );
  },
  () => {
    // 啟動失敗時顯示通用說明，不顯示內部錯誤細節。
    reactRoot.render(
      <main>
        <h1>無法啟動</h1>
        <p>資料服務尚未接上，請稍後再試。</p>
      </main>,
    );
  },
);
