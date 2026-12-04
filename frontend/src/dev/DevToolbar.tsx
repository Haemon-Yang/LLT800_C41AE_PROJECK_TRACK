// 僅開發用：切換目前使用者與模擬情境，方便驗證按鈕顯示與狀態畫面。正式建置不含。

import { useId, useState } from 'react';
import type { DevControls, DevMode } from '../types';

const MODE_LABELS: Record<DevMode, string> = {
  normal: '正常',
  slow: '載入很慢',
  error: '連線失敗',
  empty: '沒有任何資料',
};

interface DevToolbarProps {
  controls: DevControls;
  /** 切換身分、模式或重設資料後呼叫，讓畫面重新載入。 */
  onChange: () => void;
}

export default function DevToolbar({ controls, onChange }: DevToolbarProps) {
  const id = useId();
  const [userId, setUserId] = useState(controls.getCurrentUserId());
  const [mode, setMode] = useState(controls.getMode());

  return (
    <div className="dev-toolbar" role="region" aria-label="開發用控制項">
      <strong>僅開發用</strong>
      <label htmlFor={`${id}-user`}>目前使用者</label>
      <select
        id={`${id}-user`}
        value={userId}
        onChange={(e) => {
          controls.setCurrentUserId(e.target.value);
          setUserId(e.target.value);
          onChange();
        }}
      >
        {controls.users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.display_name}
          </option>
        ))}
      </select>
      <label htmlFor={`${id}-mode`}>模擬情境</label>
      <select
        id={`${id}-mode`}
        value={mode}
        onChange={(e) => {
          const next = e.target.value as DevMode;
          controls.setMode(next);
          setMode(next);
          onChange();
        }}
      >
        {(Object.keys(MODE_LABELS) as DevMode[]).map((key) => (
          <option key={key} value={key}>
            {MODE_LABELS[key]}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => {
          controls.resetData();
          onChange();
        }}
      >
        重設假資料
      </button>
    </div>
  );
}
