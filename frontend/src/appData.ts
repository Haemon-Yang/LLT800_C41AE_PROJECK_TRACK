// 一次載入畫面需要的資料，並建立查詢用的對照表。所有資料都經過 api 模組。

import { api } from './api';
import type { Category, DateString, EventRecord, Member, Profile, Project, Tag } from './types';

export interface AppData {
  me: Profile;
  /** 這份資料是用哪個 project 要求載入的（重新載入期間用來辨識過期資料）。 */
  requestedProjectId: string | null;
  /** 我所屬的全部 project。 */
  projects: Project[];
  /** 目前檢視的 project；沒有加入任何 project 時是 null（其餘資料為空）。類別也是這個 project 的。 */
  project: Project | null;
  users: Member[];
  categories: Category[];
  tags: Tag[];
  events: EventRecord[];
}

export interface Lookups {
  usersById: ReadonlyMap<string, Member>;
  categoriesById: ReadonlyMap<string, Category>;
  tagsById: ReadonlyMap<string, Tag>;
}

export function makeLookups(data: Pick<AppData, 'users' | 'categories' | 'tags'>): Lookups {
  return {
    usersById: new Map(data.users.map((u) => [u.id, u])),
    categoriesById: new Map(data.categories.map((c) => [c.id, c])),
    tagsById: new Map(data.tags.map((t) => [t.id, t])),
  };
}

/** requestedProjectId 不是我的 project 時改用第一個。 */
export async function loadAppData(
  requestedProjectId: string | null,
  from: DateString,
  to: DateString,
  includeOwnDeleted: boolean,
): Promise<AppData> {
  const [me, projects] = await Promise.all([api.getCurrentUser(), api.listMyProjects()]);
  const project = projects.find((p) => p.id === requestedProjectId) ?? projects[0] ?? null;
  if (!project) return { me, requestedProjectId, projects, project, users: [], categories: [], tags: [], events: [] };
  const [users, categories, tags, events] = await Promise.all([
    api.listUsers(project.id),
    api.listCategories(project.id),
    api.listTags(project.id),
    api.listEvents({ project_id: project.id, from, to, include_own_deleted: includeOwnDeleted }),
  ]);
  return { me, requestedProjectId, projects, project, users, categories, tags, events };
}
