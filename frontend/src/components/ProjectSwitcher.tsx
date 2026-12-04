import { useState } from 'react';
import { Icon } from './Icon';
import type { Project } from '../types';

interface ProjectSwitcherProps {
  projects: readonly Project[];
  current: Project | null;
  onSelect: (projectId: string) => void;
}

/** 側邊欄最上方：顯示目前 project，隸屬多個 project 時可以切換。 */
export function ProjectSwitcher({ projects, current, onSelect }: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const label = current?.name ?? '尚未加入 project';
  const canSwitch = projects.length > 1;

  if (!canSwitch) {
    return (
      <div className="sidebar-brand" title="目前的 project">
        {label}
      </div>
    );
  }

  return (
    <div
      className="project-switcher"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="sidebar-brand project-switcher-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="project-switcher-name">{label}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
      </button>
      {open && (
        <ul className="project-menu" role="listbox" aria-label="切換 project">
          {projects.map((project) => (
            <li key={project.id} role="option" aria-selected={project.id === current?.id}>
              <button
                type="button"
                className="project-menu-item"
                aria-current={project.id === current?.id ? 'true' : undefined}
                onClick={() => {
                  setOpen(false);
                  onSelect(project.id);
                }}
              >
                {project.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
