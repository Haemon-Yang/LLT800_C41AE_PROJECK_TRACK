import { useState } from 'react';
import { Icon, type IconName } from './Icon';
import { ProjectSwitcher } from './ProjectSwitcher';
import { UserDialog } from './UserDialog';
import type { ViewId } from '../lib/view';
import type { Profile, Project } from '../types';

const MENU_ITEMS: readonly { id: ViewId; label: string; icon: IconName }[] = [
  { id: 'overview', label: '總覽', icon: 'overview' },
  { id: 'mine', label: '我的工作', icon: 'tasks' },
  { id: 'assign', label: '項目指派', icon: 'assign' },
  { id: 'timeline', label: '時間軸', icon: 'timeline' },
  { id: 'records', label: '紀錄', icon: 'records' },
];

/** 指派功能還沒接資料庫，目前只在開發模式的選單出現。 */

interface SidebarProps {
  current: ViewId;
  user: Profile | null;
  projects: readonly Project[];
  project: Project | null;
  onSelectProject: (projectId: string) => void;
  onNavigate: (view: ViewId) => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  onNameChanged: () => void;
}

/**
 * 平時只露出 icon（占 64px）；游標移入或鍵盤聚焦時向右展開並蓋在內容上，移出自動收合。
 * 展開不會推動內容，所以不需要「收合選單」按鈕。
 */
export function Sidebar({ current, user, projects, project, onSelectProject, onNavigate, onOpenSettings, onSignOut, onNameChanged }: SidebarProps) {
  const [showUser, setShowUser] = useState(false);

  return (
    <aside className="sidebar">
      <div className="sidebar-panel">
        <ProjectSwitcher projects={projects} current={project} onSelect={onSelectProject} />
        <nav aria-label="主選單">
          <ul>
            {MENU_ITEMS.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="sidebar-item"
                  aria-current={item.id === current ? 'page' : undefined}
                  aria-label={item.label}
                  onClick={() => onNavigate(item.id)}
                >
                  <Icon name={item.icon} />
                  <span className="sidebar-label">{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <button type="button" className="sidebar-item sidebar-settings" aria-label="設定" disabled={!user} onClick={onOpenSettings}>
          <Icon name="settings" />
          <span className="sidebar-label">設定</span>
        </button>
        <button
          type="button"
          className="sidebar-item sidebar-user"
          aria-label={user?.display_name ?? '使用者'}
          disabled={!user}
          onClick={() => setShowUser(true)}
        >
          <Icon name="user" />
          <span className="sidebar-label">{user?.display_name ?? '使用者'}</span>
        </button>
      </div>
      {showUser && user && <UserDialog user={user} projects={projects} onClose={() => setShowUser(false)} onSignOut={onSignOut} onNameChanged={onNameChanged} />}
    </aside>
  );
}
