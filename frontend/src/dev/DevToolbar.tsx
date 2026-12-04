// 僅開發用：顯示目前登入者並提供登出，方便換身分驗證。正式建置不含。

interface DevToolbarProps {
  userName: string | null;
  onSignOut: () => void;
}

export default function DevToolbar({ userName, onSignOut }: DevToolbarProps) {
  return (
    <div className="dev-toolbar" role="region" aria-label="開發用控制項">
      <strong>僅開發用</strong>
      <span>目前使用者：{userName ?? '（載入中）'}</span>
      <button type="button" onClick={onSignOut}>
        登出
      </button>
    </div>
  );
}
