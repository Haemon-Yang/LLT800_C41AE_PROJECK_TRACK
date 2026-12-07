import { useEffect, useRef } from 'react';
import { isBackdropClick } from '../lib/dialog';
import type { Profile } from '../types';

interface SettingsDialogProps {
  user: Profile;
  /** 目前有沒有 project（沒有 project 時，和 project 有關的設定用不了）。 */
  hasProject: boolean;
  onOpenTags: () => void;
  onOpenAdmin: () => void;
  onClose: () => void;
}

interface Section {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  /** 這個身分看不看得到這一區。畫面只是隱藏，能不能做由資料庫決定。 */
  visible: (user: Profile) => boolean;
  /** 還缺條件（例如沒有 project）時的說明；有值就停用按鈕。 */
  unavailable?: (hasProject: boolean) => string | null;
  run: () => void;
}

/** 設定。依身分顯示不同區塊；目前所有已核准的成員都有「管理 tag」，管理者專屬的區塊之後加在這裡。 */
export function SettingsDialog({ user, hasProject, onOpenTags, onOpenAdmin, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const sections: Section[] = [
    {
      id: 'tags',
      title: '管理 tag',
      description: '同一個 project 的成員共用同一組 tag。可以新增、改名、刪除；刪除會從這個 project 所有事件移除該 tag。',
      actionLabel: '開啟',
      visible: () => true,
      unavailable: (has) => (has ? null : '你還沒有加入任何 project'),
      run: onOpenTags,
    },
    {
      id: 'admin',
      title: '帳號管理',
      description: '核准、停用、啟用帳號與改角色；管理 project 成員與固定類別；查看稽核紀錄。管理者只管帳號，不能修改別人的事件。',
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
      <ul className="settings-list">
        {shown.map((section) => {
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
      <div className="button-row">
        <button type="button" className="button" onClick={onClose} autoFocus>
          關閉
        </button>
      </div>
    </dialog>
  );
}
