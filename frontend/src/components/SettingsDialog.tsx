import { useEffect, useRef } from 'react';
import { isBackdropClick } from '../lib/dialog';
import type { Profile } from '../types';

interface SettingsDialogProps {
  user: Profile;
  /** 目前有沒有 project（沒有 project 時，和 project 有關的設定用不了）。 */
  hasProject: boolean;
  onOpenTags: () => void;
  onOpenCategories: () => void;
  onOpenAdmin: () => void;
  onClose: () => void;
}

/** 設定分兩區：所有人都有的「一般功能」，與只有管理者看得到的「管理者功能」。 */
type Group = 'general' | 'admin';

const GROUPS: readonly { id: Group; title: string }[] = [
  { id: 'general', title: '一般功能' },
  { id: 'admin', title: '管理者功能' },
];

interface Section {
  id: string;
  group: Group;
  title: string;
  description: string;
  actionLabel: string;
  /** 這個身分看不看得到這一區。畫面只是隱藏，能不能做由資料庫決定。 */
  visible: (user: Profile) => boolean;
  /** 還缺條件（例如沒有 project）時的說明；有值就停用按鈕。 */
  unavailable?: (hasProject: boolean) => string | null;
  run: () => void;
}

/** 設定。依身分顯示不同區塊；所有已核准的成員都有「管理 tag」與「管理固定類別」，管理者專屬的區塊放在管理者功能。 */
export function SettingsDialog({ user, hasProject, onOpenTags, onOpenCategories, onOpenAdmin, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const sections: Section[] = [
    {
      id: 'tags',
      group: 'general',
      title: '管理 tag',
      description: '同一個 project 的成員共用同一組 tag。可以新增、改名、刪除；刪除會從這個 project 所有事件移除該 tag。',
      actionLabel: '開啟',
      visible: () => true,
      unavailable: (has) => (has ? null : '你還沒有加入任何 project'),
      run: onOpenTags,
    },
    {
      id: 'categories',
      group: 'general',
      title: '管理固定類別',
      description: '每個 project 有自己的一組固定類別，同一個 project 的成員都可以新增、改名、停用；不影響其他 project。',
      actionLabel: '開啟',
      visible: () => true,
      unavailable: (has) => (has ? null : '你還沒有加入任何 project'),
      run: onOpenCategories,
    },
    {
      id: 'admin',
      group: 'admin',
      title: '帳號管理',
      description: '建立帳號、核准、停用、啟用帳號與改角色；管理 project 與成員；查看稽核紀錄。',
      actionLabel: '開啟',
      // 只是隱藏入口；資料庫對非管理者的呼叫一律拒絕。
      visible: (u) => u.role === 'admin',
      run: onOpenAdmin,
    },
  ];
  const shown = sections.filter((s) => s.visible(user));

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="settings-title" onClose={onClose} onClick={(event) => isBackdropClick(event) && onClose()}>
      <h2 id="settings-title">設定</h2>
      {GROUPS.map((group) => {
        const items = shown.filter((s) => s.group === group.id);
        if (items.length === 0) return null;
        return (
          <section key={group.id} className={`settings-group settings-group-${group.id}`} aria-labelledby={`settings-group-${group.id}`}>
            <h3 id={`settings-group-${group.id}`}>
              {group.title}
              {group.id === 'admin' && <span className="status-badge status-pending">管理者</span>}
            </h3>
            <ul className="settings-list">
              {items.map((section) => {
                const blocked = section.unavailable?.(hasProject) ?? null;
                return (
                  <li key={section.id}>
                    <div>
                      <strong>{section.title}</strong>
                      <p className="muted">{blocked ?? section.description}</p>
                    </div>
                    <button type="button" className="button" disabled={blocked !== null} onClick={section.run}>
                      {section.actionLabel}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <div className="button-row">
        <button type="button" className="button" onClick={onClose} autoFocus>
          關閉
        </button>
      </div>
    </dialog>
  );
}
