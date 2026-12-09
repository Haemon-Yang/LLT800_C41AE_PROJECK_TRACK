import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { userMessage } from './api/errors';
import { loadAppData, makeLookups } from './appData';
import { EventPanel, type PanelContext, type PanelState } from './components/EventPanel';
import { AssignView } from './components/AssignView';
import { Block } from './components/Block';
import { FilterBar } from './components/FilterBar';
import { MineView } from './components/MineView';
import { Icon, type IconName } from './components/Icon';
import { Overview } from './components/Overview';
import { RecordsView } from './components/RecordsView';
import { Sidebar } from './components/Sidebar';
import { SettingsDialog } from './components/SettingsDialog';
import { CategoryManager } from './components/CategoryManager';
import { TagManager } from './components/TagManager';
import { AdminDialog } from './components/admin/AdminDialog';
import { EmptyState, ErrorState, Skeleton } from './components/StateViews';
import { Timeline } from './components/Timeline';
import { AUTO_REFRESH_AFTER_MS } from './config';
import { useAsync } from './hooks/useAsync';
import { assignmentsFromEvents } from './lib/assignments';
import { addDays, todayLocal } from './lib/dates';
import {
  applyFilters,
  categoryOptions,
  defaultFilters,
  effectiveRange,
  isDefaultFilters,
  tagOptions,
  type Filters,
} from './lib/filters';
import { parseUrlState, toSearch, type UrlState } from './lib/urlState';
import type { ViewId } from './lib/view';

// 開發用控制項只在開發模式載入；正式建置時 import.meta.env.DEV 是 false，這一行會被整段移除。
const DevToolbar = import.meta.env.DEV ? lazy(() => import('./dev/DevToolbar')) : null;
// 指派檢視還沒接資料庫，目前只在開發模式用範例資料預覽。

const VIEW_TITLES: Record<ViewId, string> = { overview: '總覽', mine: '我的工作', timeline: '時間軸', records: '紀錄', assign: '項目指派' };

const PROJECT_KEY = 'project_board_current_project';

const VIEW_ICONS: Record<ViewId, IconName> = { overview: 'overview', mine: 'tasks', timeline: 'timeline', records: 'records', assign: 'assign' };

export function App({ onSignOut }: { onSignOut: () => void }) {
  const today = todayLocal();
  const [state, setState] = useState<UrlState>(() => parseUrlState(window.location.search, today));
  const [panel, setPanel] = useState<PanelState | null>(null);
  // 篩選區塊平時收起；切換選單時也收起。
  const [filterOpen, setFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  // 目前檢視的 project：只是畫面偏好，不是權限；能不能看由資料層依成員資格決定。
  const [projectId, setProjectId] = useState<string | null>(() => window.localStorage.getItem(PROJECT_KEY));
  const { view, filters } = state;
  const range = effectiveRange(filters);

  // 「項目指派」不用上方的日期篩選，改看過去一年內開始的全部指派（開始日不可晚於今天）。
  const loadRange = view === 'assign' ? { from: addDays(today, -365), to: today } : range;
  const load = useAsync(
    () => loadAppData(projectId, loadRange.from, loadRange.to, filters.show_deleted),
    [projectId, loadRange.from, loadRange.to, filters.show_deleted],
  );

  // 記住的 project 已不是我的（被移出、換使用者）時，載入結果會退回第一個；同步回來。
  const effectiveProjectId = load.data?.project?.id ?? null;
  const loadedFor = load.data?.requestedProjectId;
  useEffect(() => {
    // 重新載入期間 data 還是舊的（loadedFor 不等於 projectId），不能拿來覆蓋剛選的 project。
    if (loadedFor === projectId && effectiveProjectId !== null && effectiveProjectId !== projectId) {
      setProjectId(effectiveProjectId);
      window.localStorage.setItem(PROJECT_KEY, effectiveProjectId);
    }
  }, [effectiveProjectId, loadedFor, projectId]);

  function switchProject(id: string) {
    if (id === projectId) return;
    setProjectId(id);
    window.localStorage.setItem(PROJECT_KEY, id);
    setPanel(null);
    setFilterOpen(false);
    // 人員、tag 篩選只在原本的 project 有意義，換 project 時一併清掉。
    updateState({ view, filters: { ...defaultFilters(today) } }, false);
  }

  // 網址只記檢視與篩選條件。搜尋文字不進網址，所以返回上一頁時保留目前輸入的文字。
  useEffect(() => {
    const onPopState = () =>
      setState((previous) => {
        const parsed = parseUrlState(window.location.search, todayLocal());
        return { ...parsed, filters: { ...parsed.filters, text: previous.filters.text } };
      });
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // 視窗回到前景就重新整理（短時間內剛載入過的除外）。不用輪詢或即時訂閱。
  const lastLoadedAt = useRef(Date.now());
  useEffect(() => {
    if (load.status === 'success') lastLoadedAt.current = Date.now();
  }, [load.status, load.data]);
  const { reload } = load;
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoadedAt.current > AUTO_REFRESH_AFTER_MS) reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  function updateState(next: UrlState, push: boolean) {
    setState(next);
    window.history[push ? 'pushState' : 'replaceState'](null, '', toSearch(next, today));
  }

  const data = load.data;
  const lookups = useMemo(() => (data ? makeLookups(data) : null), [data]);
  const filteredEvents = useMemo(
    () => (data && lookups ? applyFilters(data.events, view === 'mine' ? { ...filters, user_ids: [] } : filters, lookups) : []),
    [data, lookups, filters, view],
  );

  const panelContext: PanelContext | null =
    data && lookups && data.project
      ? { ...lookups, me: data.me, project: data.project, categories: data.categories, tags: data.tags, events: data.events, today }
      : null;

  const tagUsage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of data?.events ?? []) for (const id of event.tag_ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [data]);

  const clearFilters = () => updateState({ view, filters: { ...defaultFilters(today) } }, false);
  const openPanel = (next: PanelState | null) => setPanel(next);

  function selectCluster(ids: string[]) {
    const [first] = ids;
    if (first === undefined) return;
    if (ids.length === 1) {
      openPanel({ kind: 'view', id: first });
      return;
    }
    const picked = ids.flatMap((id) => data?.events.find((e) => e.id === id) ?? []);
    const dates = picked.map((e) => e.event_date).sort();
    const owner = picked[0] ? lookups?.usersById.get(picked[0].user_id)?.display_name : undefined;
    openPanel({
      kind: 'list',
      ids,
      title: `${owner ?? ''} 的事件`.trim(),
      subtitle: `${dates[0] ?? ''} 至 ${dates[dates.length - 1] ?? ''}・共 ${ids.length} 筆（時間軸上合併的標記）`,
    });
  }

  function renderBody() {
    if (load.status === 'error') {
      return <ErrorState message={userMessage(load.error)} onRetry={load.reload} />;
    }
    if (data && !data.project) {
      return (
        <div className="state-box" role="status">
          <p>你還沒有加入任何 project。請聯絡管理者把你加入 project。</p>
        </div>
      );
    }
    if (!data || !lookups || !panelContext) return <Skeleton />;
    if (view === 'assign') {
      return (
        <AssignView
          items={assignmentsFromEvents(data.events)}
          users={data.users}
          today={today}
          meId={data.me.id}
          canAssign={data.users.some((u) => u.id === data.me.id && u.is_lead === true)}
          onAssign={() => openPanel({ kind: 'assign' })}
          onChanged={reload}
          onOpenEvent={(id, mode) => openPanel({ kind: mode, id })}
        />
      );
    }
    // 「我的工作」只看自己，人員篩選不適用。
    const visibleEvents = view === 'mine' ? filteredEvents.filter((e) => e.user_id === data.me.id || e.assignee_id === data.me.id) : filteredEvents;
    if (visibleEvents.length === 0) {
      return <EmptyState canClear={!isDefaultFilters(filters, today)} onClear={clearFilters} />;
    }

    const shownUsers = filters.user_ids.length > 0 ? data.users.filter((u) => filters.user_ids.includes(u.id)) : data.users;
    const open = (id: string) => openPanel({ kind: 'view', id });
    if (view === 'overview') {
      return <Overview users={shownUsers} events={visibleEvents} lookups={lookups} from={range.from} to={range.to} onOpen={open} onOpenMany={(list) => openPanel({ kind: 'list', ...list })} />;
    }
    if (view === 'mine') {
      return (
        <MineView
          events={visibleEvents}
          ctx={panelContext}
          from={range.from}
          to={range.to}
          onOpen={open}
          onEdit={(id) => openPanel({ kind: 'edit', id })}
          onChanged={load.reload}
        />
      );
    }
    if (view === 'timeline') {
      return (
        <Block title="時間軸" subtitle={`${range.from} 至 ${range.to}`}>
          <Timeline
            users={shownUsers}
            events={visibleEvents}
            categories={data.categories}
            categoriesById={lookups.categoriesById}
            startDate={range.from}
            endDate={range.to}
            selectedId={panel && (panel.kind === 'view' || panel.kind === 'edit') ? panel.id : null}
            onSelect={(events) => selectCluster(events.map((e) => e.id))}
          />
        </Block>
      );
    }
    return (
      <RecordsView
        events={visibleEvents}
        ctx={panelContext}
        onOpen={open}
        onChanged={load.reload}
      />
    );
  }

  return (
    <div className="app">
      <Sidebar
        current={view}
        user={data?.me ?? null}
        projects={data?.projects ?? []}
        project={data?.project ?? null}
        onSelectProject={switchProject}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={onSignOut}
        onNameChanged={load.reload}
        onNavigate={(next) => {
          setFilterOpen(false);
          updateState({ view: next, filters }, true);
        }}
      />
      <main>
        <div className="page-header">
          <h1>
            <span className="page-title-icon">
              <Icon name={VIEW_ICONS[view]} size={22} />
            </span>
            {VIEW_TITLES[view]}
          </h1>
          {view !== 'assign' && (
          <button type="button" className="button button-primary" disabled={!panelContext} onClick={() => openPanel({ kind: 'create' })}>
            <Icon name="plus" size={16} />
            新增事件
          </button>
          )}
        </div>
        {view !== 'assign' && (
        <Block
          title="篩選"
          subtitle={isDefaultFilters(filters, today) ? undefined : '已套用篩選條件'}
          collapse={{ open: filterOpen, onToggle: () => setFilterOpen((open) => !open) }}
        >
          <FilterBar
            filters={filters}
            users={data?.users ?? []}
            hidePeople={view === 'mine'}
            categoryOptions={data && lookups ? categoryOptions(data.categories, data.events, lookups.categoriesById) : []}
            tagOptions={data ? tagOptions(data.tags) : []}
            isDefault={isDefaultFilters(filters, today)}
            refreshing={load.status === 'loading'}
            onChange={(next: Filters) => updateState({ view, filters: next }, false)}
            onClear={clearFilters}
            onRefresh={load.reload}
          />
        </Block>
        )}
        <div className="page" aria-busy={load.status === 'loading'}>
          {renderBody()}
        </div>
        {settingsOpen && data && (
          <SettingsDialog
            user={data.me}
            hasProject={data.project !== null}
            onOpenAdmin={() => {
              setSettingsOpen(false);
              setAdminOpen(true);
            }}
            onOpenTags={() => {
              setSettingsOpen(false);
              setTagsOpen(true);
            }}
            onOpenCategories={() => {
              setSettingsOpen(false);
              setCategoriesOpen(true);
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {adminOpen && data && data.me.role === 'admin' && (
          <AdminDialog
            meId={data.me.id}
            onClose={() => {
              setAdminOpen(false);
              // 在帳號管理改了成員、project、帳號狀態，主畫面的資料（人員列、project 清單）要跟著更新。
              reload();
            }}
          />
        )}
        {tagsOpen && panelContext && (
          <TagManager
            projectId={panelContext.project.id}
            projectName={panelContext.project.name}
            tags={panelContext.tags}
            usage={tagUsage}
            onChanged={load.reload}
            onClose={() => setTagsOpen(false)}
          />
        )}
        {categoriesOpen && panelContext && (
          <CategoryManager
            projectId={panelContext.project.id}
            projectName={panelContext.project.name}
            categories={panelContext.categories}
            onChanged={load.reload}
            onClose={() => setCategoriesOpen(false)}
          />
        )}
        {panel && panelContext && (
          <EventPanel
            panel={panel}
            ctx={panelContext}
            onNavigate={openPanel}
            onClose={() => openPanel(null)}
            onChanged={load.reload}
          />
        )}
      </main>
      {DevToolbar && (
        <Suspense fallback={null}>
          <DevToolbar userName={data?.me.display_name ?? null} onSignOut={onSignOut} />
        </Suspense>
      )}
    </div>
  );
}
