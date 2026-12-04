import { useState } from 'react';
import { Icon, type IconName } from './Icon';
import { ProjectSwitcher } from './ProjectSwitcher';
import { UserDialog } from './UserDialog';
import type { ViewId } from '../lib/view';
import type { Profile, Project } from '../types';

const MENU_ITEMS: readonly { id: ViewId; label: string; icon: IconName }[] = [
  { id: 'overview', label: '總覽', icon: 'overview' },
  { id: 'mine', label: '我的工作', icon: 'user' },
  { id: 'timeline', label: '時間軸', icon: 'timeline' },
  { id: 'records', label: '紀錄', icon: 'records' },
];

interface SidebarProps {
  current: ViewId;
  user: Profile | null;
  projects: readonly Project[];
  project: Project | null;
  onSelectProject: (projectId: string) => void;
  onNavigate: (view: ViewId) => void;
}

export function Sidebar({ current, user, projects, project, onSelectProject, onNavigate }: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showUser, setShowUser] = useState(false);

  return (
    <aside className={collapsed ? 'sidebar sidebar-collapsed' : 'sidebar'}>
      <ProjectSwitcher projects={projects} current={project} onSelect={onSelectProject} />
      <nav aria-label="主選單">
        <ul>
          {MENU_ITEMS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="sidebar-item"
                aria-current={item.id === current ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <Icon name={item.icon} />
                <span className="sidebar-label">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <button
        type="button"
        className="sidebar-item sidebar-user"
        disabled={!user}
        title={collapsed ? (user?.display_name ?? '使用者') : undefined}
        onClick={() => setShowUser(true)}
      >
        <Icon name="user" />
        <span className="sidebar-label">{user?.display_name ?? '使用者'}</span>
      </button>
      <button
        type="button"
        className="sidebar-item sidebar-toggle"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
      >
        <Icon name={collapsed ? 'expand' : 'collapse'} />
        <span className="sidebar-label">收合選單</span>
      </button>
      {showUser && user && <UserDialog user={user} projects={projects} onClose={() => setShowUser(false)} />}
    </aside>
  );
}
