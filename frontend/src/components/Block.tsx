import { useId } from 'react';
import { Icon } from './Icon';

interface BlockProps {
  title: string;
  /** 標題旁的補充說明，例如日期範圍。 */
  subtitle?: string;
  /** 標題列右側的操作按鈕。 */
  actions?: React.ReactNode;
  /** 給了就變成可收合的區塊（受控）：標題列可點，open 為 false 時不顯示內容。 */
  collapse?: { open: boolean; onToggle: () => void };
  children: React.ReactNode;
}

/** 每一頁用區塊分開不同功能，每個區塊都有標題。 */
export function Block({ title, subtitle, actions, collapse, children }: BlockProps) {
  const id = useId();
  const bodyId = useId();
  const open = collapse ? collapse.open : true;
  const heading = (
    <div>
      <h2 id={id}>{title}</h2>
      {subtitle && <p className="block-subtitle">{subtitle}</p>}
    </div>
  );
  return (
    <section className="block" aria-labelledby={id}>
      <header className={open ? 'block-header' : 'block-header block-header-closed'}>
        {collapse ? (
          <button
            type="button"
            className="block-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={collapse.onToggle}
          >
            {heading}
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
          </button>
        ) : (
          heading
        )}
        {actions && <div className="block-actions">{actions}</div>}
      </header>
      {open && (
        <div className="block-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}
