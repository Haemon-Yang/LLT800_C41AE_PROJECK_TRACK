import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { ApiError, userMessage } from '../api/errors';
import type { Lookups } from '../appData';
import { categoryLabel, draftToInput, emptyDraft, eventToDraft, parseTagsText, type EventDraft } from '../lib/draft';
import { NEUTRAL_MARKER_COLOR } from '../config';
import { formatDateTime, safeColor } from '../lib/format';
import { validateEventFields, type FieldErrors } from '../lib/validation';
import { useAsync } from '../hooks/useAsync';
import { ConfirmDialog, deleteMessage } from './ConfirmDialog';
import { isBackdropClick } from '../lib/dialog';
import { Icon } from './Icon';
import { Skeleton } from './StateViews';
import type { Category, ChangeType, DateString, EventRecord, EventRevision, Profile, Project, Tag } from '../types';

/** 事件清單視窗：title 說明是誰的／哪一段，subtitle 放時間範圍與筆數。 */
export interface ListPanel {
  kind: 'list';
  ids: string[];
  title: string;
  subtitle?: string;
}

export type PanelState =
  | ListPanel
  /** back：從清單點進來時帶著清單，才能回到上一頁。 */
  | { kind: 'view'; id: string; back?: ListPanel }
  | { kind: 'edit'; id: string }
  | { kind: 'create' };

export interface PanelContext extends Lookups {
  me: Profile;
  /** 目前檢視的 project：新增事件、匯入都發生在這裡。 */
  project: Project;
  categories: readonly Category[];
  tags: readonly Tag[];
  events: readonly EventRecord[];
  today: DateString;
}

interface EventPanelProps {
  panel: PanelState;
  ctx: PanelContext;
  onNavigate: (panel: PanelState) => void;
  onClose: () => void;
  /** 資料有變動（新增、修改、刪除、還原）或需要重新載入。 */
  onChanged: () => void;
}

const CHANGE_LABELS: Record<ChangeType, string> = {
  create: '建立',
  update: '修改',
  delete: '標記刪除',
  restore: '還原',
};

interface ActionError {
  message: string;
  conflict: boolean;
}

function toActionError(error: unknown): ActionError {
  return { message: userMessage(error), conflict: error instanceof ApiError && error.code === 'version_conflict' };
}

const PANEL_TITLES: Record<PanelState['kind'], string> = {
  create: '新增事件',
  edit: '修改事件',
  list: '事件清單',
  view: '事件詳細',
};

/** 新增、修改、檢視事件都在跳出的視窗裡進行。 */
export function EventPanel({ panel, ctx, onNavigate, onClose, onChanged }: EventPanelProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} className="dialog dialog-wide" aria-label={panel.kind === 'list' ? panel.title : PANEL_TITLES[panel.kind]} onClose={onClose}
      onClick={(event) => {
        if (isBackdropClick(event)) onClose();
      }}
    >
      <div className="panel-header">
        {panel.kind === 'view' && panel.back && (
          <button
            type="button"
            className="icon-button"
            aria-label="返回清單"
            title="返回清單"
            onClick={() => panel.back && onNavigate(panel.back)}
          >
            <Icon name="back" />
          </button>
        )}
        <div className="panel-title">
          <h2>{panel.kind === 'list' ? panel.title : PANEL_TITLES[panel.kind]}</h2>
          {panel.kind === 'list' && panel.subtitle && <p className="block-subtitle">{panel.subtitle}</p>}
        </div>
        <button type="button" className="icon-button" aria-label="關閉視窗" title="關閉" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <PanelBody panel={panel} ctx={ctx} onNavigate={onNavigate} onClose={onClose} onChanged={onChanged} />
    </dialog>
  );
}

/** 類別：固定類別帶色點，自行輸入或未分類用灰點。 */
function CategoryBadge({ event, ctx }: { event: EventRecord; ctx: PanelContext }) {
  const category = event.category_id === null ? undefined : ctx.categoriesById.get(event.category_id);
  const color = category ? safeColor(category.color, NEUTRAL_MARKER_COLOR) : NEUTRAL_MARKER_COLOR;
  return (
    <span className="category-badge">
      <span className="legend-dot" style={{ background: color }} />
      {categoryLabel(event, ctx.categoriesById) ?? '未分類'}
    </span>
  );
}

function PanelBody({ panel, ctx, onNavigate, onClose, onChanged }: EventPanelProps) {
  if (panel.kind === 'create') {
    return (
      <EventForm
        key="create"
        ctx={ctx}
        event={null}
        onCancel={onClose}
        onSaved={() => {
          onChanged();
          onClose();
        }}
        onConflictReload={() => {
          onChanged();
          onClose();
        }}
      />
    );
  }

  if (panel.kind === 'list') {
    const items = panel.ids.flatMap((id) => ctx.events.find((e) => e.id === id) ?? []);
    return (
      <ul className="panel-list">
        <li className="list-head" aria-hidden="true">
          <span className="list-item-date">日期</span>
          <span className="category-badge-head">類別</span>
          <span>做了什麼</span>
        </li>
        {items.map((event) => (
          <li key={event.id}>
            <button type="button" className="list-item" onClick={() => onNavigate({ kind: 'view', id: event.id, back: panel })}>
              <span className="list-item-date">{event.event_date}</span>
              <CategoryBadge event={event} ctx={ctx} />
              <span className="plain-text list-item-what">{event.what}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  const event = ctx.events.find((e) => e.id === panel.id);
  if (!event) {
    return (
      <div className="panel-body">
        <p>這筆事件不在目前載入的範圍內：可能被日期範圍排除，或已標記刪除（勾選「顯示自己已刪除的事件」就能看到並還原）。</p>
        <button type="button" className="button" onClick={onClose}>
          關閉
        </button>
      </div>
    );
  }

  if (panel.kind === 'edit') {
    return (
      <EventForm
        key={`edit-${event.id}`}
        ctx={ctx}
        event={event}
        onCancel={onClose}
        onSaved={() => {
          onChanged();
          onClose();
        }}
        onConflictReload={() => {
          onChanged();
          onNavigate({ kind: 'view', id: event.id });
        }}
      />
    );
  }

  return <EventDetail key={event.id} event={event} ctx={ctx} onNavigate={onNavigate} onClose={onClose} onChanged={onChanged} />;
}

// ---- 詳細 ----

interface EventDetailProps {
  event: EventRecord;
  ctx: PanelContext;
  onNavigate: (panel: PanelState) => void;
  onClose: () => void;
  onChanged: () => void;
}

function EventDetail({ event, ctx, onNavigate, onClose, onChanged }: EventDetailProps) {
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const isMine = event.user_id === ctx.me.id;
  const isDeleted = event.deleted_at !== null;
  const owner = ctx.usersById.get(event.user_id)?.display_name ?? '未知使用者';
  const category = categoryLabel(event, ctx.categoriesById);
  const tagNames = event.tag_ids.flatMap((id) => ctx.tagsById.get(id)?.name ?? []);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
      onClose();
    } catch (caught) {
      setError(toActionError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-body">
      {confirmingDelete && (
        <ConfirmDialog
          title="確定要標記刪除這筆事件嗎？"
          message={deleteMessage(event.event_date, event.what)}
          confirmLabel="標記刪除"
          danger
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            void act(() => api.deleteEvent(event.id, event.revision));
          }}
        />
      )}
      {isDeleted && <p className="notice notice-warn">這筆事件已標記刪除。</p>}
      <dl className="detail-grid">
        <dt>日期</dt>
        <dd>{event.event_date}</dd>
        <dt>擁有者</dt>
        <dd>{owner}</dd>
        <dt>類別</dt>
        <dd>
          {category ?? '未分類'}
          {category !== null && event.category_id === null && <span className="muted">（自行輸入）</span>}
        </dd>
        <dt>tag</dt>
        <dd>{tagNames.length > 0 ? tagNames.join('、') : <span className="muted">無</span>}</dd>
        <dt>做了什麼</dt>
        <dd className="plain-text">{event.what}</dd>
        <dt>成果</dt>
        <dd className="plain-text">{event.result === '' ? <span className="muted">（空）</span> : event.result}</dd>
        <dt>動機</dt>
        <dd className="plain-text">{event.motivation === '' ? <span className="muted">（空）</span> : event.motivation}</dd>
        <dt>版本</dt>
        <dd>
          第 {event.revision} 版，更新於 {formatDateTime(event.updated_at)}
        </dd>
      </dl>

      {isMine && (
        <div className="button-row">
          {isDeleted ? (
            <button type="button" className="button button-primary" disabled={busy} onClick={() => act(() => api.restoreEvent(event.id, event.revision))}>
              <Icon name="restore" size={16} />
              還原
            </button>
          ) : (
            <>
              <button type="button" className="button button-primary" disabled={busy} onClick={() => onNavigate({ kind: 'edit', id: event.id })}>
                <Icon name="edit" size={16} />
                編輯
              </button>
              <button type="button" className="button button-danger" disabled={busy} onClick={() => setConfirmingDelete(true)}>
                <Icon name="trash" size={16} />
                標記刪除
              </button>
            </>
          )}
        </div>
      )}

      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error.message}</p>
          {error.conflict && (
            <button type="button" className="button" onClick={onChanged}>
              <Icon name="refresh" size={16} />
              重新載入
            </button>
          )}
        </div>
      )}

      <History event={event} ctx={ctx} />
    </div>
  );
}

function History({ event, ctx }: { event: EventRecord; ctx: PanelContext }) {
  const history = useAsync(() => api.listRevisions(event.id), [event.id, event.revision]);

  return (
    <section className="history" aria-label="修改歷史">
      <h3>修改歷史</h3>
      {history.status === 'error' && <p className="field-error">無法載入修改歷史。</p>}
      {history.status !== 'error' && history.data === null && <Skeleton label="載入修改歷史" />}
      {history.status !== 'error' && history.data !== null && (
        <ol className="history-list">
          {history.data.map((revision) => (
            <RevisionItem key={revision.id} revision={revision} ctx={ctx} />
          ))}
        </ol>
      )}
    </section>
  );
}

function RevisionItem({ revision, ctx }: { revision: EventRevision; ctx: PanelContext }) {
  const who = ctx.usersById.get(revision.changed_by)?.display_name ?? '未知使用者';
  const { snapshot } = revision;
  return (
    <li>
      <details>
        <summary>
          第 {revision.revision} 版 · {CHANGE_LABELS[revision.change_type]} · {who} · {formatDateTime(revision.changed_at)}
        </summary>
        <dl className="detail-grid snapshot">
          <dt>日期</dt>
          <dd>{snapshot.event_date}</dd>
          <dt>做了什麼</dt>
          <dd className="plain-text">{snapshot.what}</dd>
          <dt>成果</dt>
          <dd className="plain-text">{snapshot.result}</dd>
          <dt>動機</dt>
          <dd className="plain-text">{snapshot.motivation}</dd>
          <dt>類別</dt>
          <dd>{snapshot.category ?? '未分類'}</dd>
          <dt>tag</dt>
          <dd>{snapshot.tags.length > 0 ? snapshot.tags.join('、') : '無'}</dd>
        </dl>
      </details>
    </li>
  );
}

// ---- 表單 ----

interface EventFormProps {
  ctx: PanelContext;
  /** null 代表新增。 */
  event: EventRecord | null;
  onCancel: () => void;
  onSaved: (saved: EventRecord) => void;
  onConflictReload: () => void;
}

const FIELD_LABELS = { event_date: '日期', what: '做了什麼', result: '成果', motivation: '動機' } as const;

function EventForm({ ctx, event, onCancel, onSaved, onConflictReload }: EventFormProps) {
  const id = useId();
  // 開始編輯時看到的版本；之後即使背景重新載入，送出仍用這個版本，才能偵測到衝突。
  const [baseRevision] = useState(event?.revision ?? 0);
  const [draft, setDraft] = useState<EventDraft>(() =>
    event ? eventToDraft(event, ctx.categoriesById, ctx.tagsById) : emptyDraft(ctx.today),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<ActionError | null>(null);
  const [saving, setSaving] = useState(false);

  const ownTags = ctx.tags.filter((t) => t.user_id === ctx.me.id);
  const selectedTags = parseTagsText(draft.tags_text).map((name) => name.toLowerCase());

  function set<K extends keyof EventDraft>(key: K, value: EventDraft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function toggleTag(name: string) {
    const current = parseTagsText(draft.tags_text);
    const next = selectedTags.includes(name.toLowerCase())
      ? current.filter((t) => t.toLowerCase() !== name.toLowerCase())
      : [...current, name];
    set('tags_text', next.join(', '));
  }

  async function submit(submitEvent: React.FormEvent) {
    submitEvent.preventDefault();
    const input = draftToInput(draft, [...ctx.categories], event?.category_id ?? null);
    const found = validateEventFields(input, ctx.today);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    setFormError(null);
    try {
      const saved = event ? await api.updateEvent(event.id, baseRevision, input) : await api.createEvent(ctx.project.id, input);
      onSaved(saved);
    } catch (caught) {
      setFormError(toActionError(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="panel-body event-form" onSubmit={submit} noValidate>
      <div className="form-field">
        <label htmlFor={`${id}-date`}>{FIELD_LABELS.event_date}</label>
        <input
          id={`${id}-date`}
          type="date"
          max={ctx.today}
          value={draft.event_date}
          onChange={(e) => set('event_date', e.target.value)}
          aria-invalid={errors.event_date !== undefined}
        />
        {errors.event_date && <p className="field-error">{errors.event_date}</p>}
      </div>

      {(['what', 'result', 'motivation'] as const).map((field) => (
        <div className="form-field" key={field}>
          <label htmlFor={`${id}-${field}`}>{FIELD_LABELS[field]}</label>
          <textarea
            id={`${id}-${field}`}
            rows={field === 'what' ? 3 : 4}
            value={draft[field]}
            onChange={(e) => set(field, e.target.value)}
            aria-invalid={errors[field] !== undefined}
          />
          {errors[field] && <p className="field-error">{errors[field]}</p>}
        </div>
      ))}

      <div className="form-field">
        <label htmlFor={`${id}-category`}>類別（點選固定類別，或直接輸入自己的）</label>
        <input
          id={`${id}-category`}
          list={`${id}-category-list`}
          value={draft.category_text}
          onChange={(e) => set('category_text', e.target.value)}
          placeholder="選固定類別，或直接輸入自己的類別"
          aria-invalid={errors.category_custom !== undefined}
        />
        <datalist id={`${id}-category-list`}>
          {ctx.categories.filter((c) => c.is_active).map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
        <div className="chip-row" role="group" aria-label="固定類別">
          {ctx.categories.filter((c) => c.is_active).map((c) => (
            <button
              key={c.id}
              type="button"
              className="chip"
              aria-pressed={draft.category_text.trim().toLowerCase() === c.name.toLowerCase()}
              onClick={() => set('category_text', draft.category_text.trim().toLowerCase() === c.name.toLowerCase() ? '' : c.name)}
            >
              <span className="legend-dot" style={{ background: safeColor(c.color, NEUTRAL_MARKER_COLOR) }} />
              {c.name}
            </button>
          ))}
        </div>
        {errors.category_custom && <p className="field-error">{errors.category_custom}</p>}
      </div>

      <div className="form-field">
        <label htmlFor={`${id}-tags`}>tag（以逗號分隔）</label>
        <input
          id={`${id}-tags`}
          value={draft.tags_text}
          onChange={(e) => set('tags_text', e.target.value)}
          aria-invalid={errors.tag_names !== undefined}
        />
        {ownTags.length > 0 && (
          <div className="chip-row" role="group" aria-label="我的 tag">
            {ownTags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className="chip"
                aria-pressed={selectedTags.includes(tag.name.toLowerCase())}
                onClick={() => toggleTag(tag.name)}
              >
                {tag.name}
              </button>
            ))}
          </div>
        )}
        {errors.tag_names && <p className="field-error">{errors.tag_names}</p>}
      </div>

      {formError && (
        <div className="notice notice-error" role="alert">
          <p>{formError.message}</p>
          {formError.conflict && (
            <button type="button" className="button" onClick={onConflictReload}>
              <Icon name="refresh" size={16} />
              重新載入
            </button>
          )}
        </div>
      )}

      <div className="button-row">
        <button type="submit" className="button button-primary" disabled={saving}>
          {saving ? '儲存中…' : '儲存'}
        </button>
        <button type="button" className="button" onClick={onCancel} disabled={saving}>
          取消
        </button>
      </div>
    </form>
  );
}
