import { useId, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { userMessage } from '../api/errors';
import { eventAccess } from '../lib/assignments';
import { categoryLabel, draftToInput, emptyDraft, eventToDraft, type EventDraft } from '../lib/draft';
import { downloadTextFile } from '../lib/download';
import {
  eventsToExportRows,
  eventsToImportRows,
  exportCsv,
  exportJson,
  parseImportFile,
  type ParseResult,
} from '../lib/exchange';
import { validateEventFields } from '../lib/validation';
import { Block } from './Block';
import { ConfirmDialog, deleteMessage } from './ConfirmDialog';
import { CategoryChip, TagList } from './EventMarks';
import { Icon } from './Icon';
import { StatusPair } from './StatusBadge';
import { ImportDialog } from './ImportDialog';
import type { PanelContext } from './EventPanel';
import type { EventRecord } from '../types';

type SortKey = 'event_date' | 'due_date' | 'status_basic' | 'user' | 'title' | 'what' | 'result' | 'motivation' | 'category' | 'tags';
interface Sort {
  key: SortKey;
  direction: 'asc' | 'desc';
}

const COLUMNS: readonly { key: SortKey; label: string }[] = [
  { key: 'event_date', label: '開始日' },
  { key: 'due_date', label: '期限' },
  { key: 'status_basic', label: '狀態' },
  { key: 'user', label: '人員' },
  { key: 'title', label: '標題' },
  { key: 'what', label: '做了什麼' },
  { key: 'result', label: '成果' },
  { key: 'motivation', label: '動機' },
  { key: 'category', label: '類別' },
  { key: 'tags', label: 'tag' },
];

interface RecordsViewProps {
  events: readonly EventRecord[];
  ctx: PanelContext;
  onOpen: (id: string) => void;
  onChanged: () => void;
}

interface EditState {
  id: string;
  draft: EventDraft;
  /** 開始編輯時的版本，送出時帶上，才能偵測到別處的修改。 */
  baseRevision: number;
  keepCategoryId: string | null;
  error: string | null;
}

export function RecordsView({ events, ctx, onOpen, onChanged }: RecordsViewProps) {
  const [sort, setSort] = useState<Sort>({ key: 'event_date', direction: 'desc' });
  const [edit, setEdit] = useState<EditState | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowNotice, setRowNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<EventRecord | null>(null);
  const [importState, setImportState] = useState<{ filename: string; parsed: ParseResult } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const categoryListId = useId();

  const sorted = useMemo(() => {
    const textOf = (event: EventRecord, key: SortKey): string => {
      switch (key) {
        case 'user':
          return ctx.usersById.get(event.user_id)?.display_name ?? '';
        case 'category':
          return categoryLabel(event, ctx.categoriesById) ?? '';
        case 'title':
          return event.title;
        case 'tags':
          return event.tag_ids.flatMap((id) => ctx.tagsById.get(id)?.name ?? []).join(',');
        case 'due_date':
          return event.due_date ?? '9999-99-99';
        default:
          return event[key];
      }
    };
    const factor = sort.direction === 'asc' ? 1 : -1;
    return [...events].sort(
      (a, b) => factor * textOf(a, sort.key).localeCompare(textOf(b, sort.key)) || a.id.localeCompare(b.id),
    );
  }, [events, sort, ctx.usersById, ctx.categoriesById, ctx.tagsById]);

  // 匯出：目前篩選下 project 的全部事件（任何已核准成員都可匯出別人的）；匯入仍只寫自己的。
  const exportable = events.filter((e) => e.deleted_at === null);
  const allOwnRows = useMemo(
    () =>
      eventsToImportRows(
        ctx.events.filter((e) => e.user_id === ctx.me.id && e.deleted_at === null),
        ctx.categoriesById,
        ctx.tagsById,
      ),
    [ctx.events, ctx.me.id, ctx.categoriesById, ctx.tagsById],
  );

  function toggleSort(key: SortKey) {
    setSort((previous) =>
      previous.key === key ? { key, direction: previous.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' },
    );
  }

  function startEdit(event: EventRecord) {
    setEdit({
      id: event.id,
      draft: eventToDraft(event, ctx.categoriesById, ctx.tagsById),
      baseRevision: event.revision,
      keepCategoryId: event.category_id,
      error: null,
    });
  }

  async function saveEdit() {
    if (!edit) return;
    const input = draftToInput(edit.draft, [...ctx.categories], edit.keepCategoryId);
    const problems = Object.values(validateEventFields(input, ctx.today));
    if (problems.length > 0) {
      setEdit({ ...edit, error: problems.join('；') });
      return;
    }
    setSaving(true);
    try {
      await api.updateEvent(edit.id, edit.baseRevision, input);
      setEdit(null);
      onChanged();
    } catch (error) {
      setEdit({ ...edit, error: userMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  async function removeOrRestore(event: EventRecord) {
    try {
      if (event.deleted_at === null) await api.deleteEvent(event.id, event.revision);
      else await api.restoreEvent(event.id, event.revision);
      onChanged();
      setRowNotice(null);
    } catch (error) {
      // 版本衝突等錯誤：說明原因，並重新載入讓畫面回到最新狀態。
      setRowNotice(userMessage(error));
      onChanged();
    }
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setImportState({ filename: file.name, parsed: parseImportFile(file.name, text, ctx.today) });
  }

  function exportAs(format: 'csv' | 'json') {
    const rows = eventsToExportRows(exportable, ctx.categoriesById, ctx.tagsById, ctx.usersById);
    const stamp = ctx.today;
    if (format === 'csv') downloadTextFile(`project_board_${stamp}.csv`, exportCsv(rows), 'text/csv');
    else downloadTextFile(`project_board_${stamp}.json`, exportJson(rows, new Date().toISOString()), 'application/json');
  }

  return (
    <>
      <Block title="匯入與匯出">
      <div className="toolbar">
        <span className="muted">匯出：目前篩選下的全部事件，含別人的（{exportable.length} 筆）</span>
        <button type="button" className="button" onClick={() => exportAs('csv')} disabled={exportable.length === 0}>
          <Icon name="download" size={16} />
          匯出 CSV
        </button>
        <button type="button" className="button" onClick={() => exportAs('json')} disabled={exportable.length === 0}>
          <Icon name="download" size={16} />
          匯出 JSON
        </button>
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={16} />
          匯入…
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.json"
          className="visually-hidden"
          aria-label="選擇要匯入的檔案"
          onChange={(e) => {
            void chooseFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      </Block>

      <datalist id={categoryListId}>
        {ctx.categories.filter((c) => c.is_active).map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>

      <Block
        title="事件表格"
        actions={
          <button type="button" className="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Icon name={adding ? 'close' : 'plus'} size={16} />
            {adding ? '收起新增列' : '在表格新增'}
          </button>
        }
      >
      {rowNotice && (
        <p className="notice notice-error" role="alert">
          {rowNotice}
        </p>
      )}

      <div className="table-wrap">
        <table className="records-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" className="sort-button" onClick={() => toggleSort(column.key)}>
                    {column.label}
                    {sort.key === column.key && <span aria-hidden="true">{sort.direction === 'asc' ? ' ▲' : ' ▼'}</span>}
                  </button>
                </th>
              ))}
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {adding && <QuickAddRow ctx={ctx} categoryListId={categoryListId} onAdded={onChanged} />}
            {sorted.map((event) => {
              if (edit && edit.id === event.id) {
                return (
                  <EditableRow
                    key={event.id}
                    categoryListId={categoryListId}
                    draft={edit.draft}
                    error={edit.error}
                    onChange={(draft) => setEdit({ ...edit, draft, error: null })}
                    onSubmit={saveEdit}
                    actions={
                      <>
                        <button type="button" className="button button-primary" disabled={saving} onClick={saveEdit}>
                          儲存
                        </button>
                        <button type="button" className="button" disabled={saving} onClick={() => setEdit(null)}>
                          取消
                        </button>
                      </>
                    }
                  />
                );
              }
              const access = eventAccess(event, ctx.me.id);
              const isDeleted = event.deleted_at !== null;
              return (
                <tr key={event.id} className={isDeleted ? 'row-deleted' : undefined}>
                  <td>{event.event_date}</td>
                  <td>{event.due_date ?? <span className="muted">—</span>}</td>
                  <td>
                    <StatusPair basic={event.status_basic} agile={event.status_agile} />
                  </td>
                  <td>{ctx.usersById.get(event.user_id)?.display_name ?? ''}</td>
                  <td className="plain-text cell-clamp">{event.title === '' ? <span className="muted">—</span> : event.title}</td>
                  <td className="plain-text cell-clamp">{event.what}</td>
                  <td className="plain-text cell-clamp">{event.result}</td>
                  <td className="plain-text cell-clamp">{event.motivation}</td>
                  <td>
                    <CategoryChip event={event} categoriesById={ctx.categoriesById} />
                  </td>
                  <td>
                    <TagList names={event.tag_ids.flatMap((id) => ctx.tagsById.get(id)?.name ?? [])} />
                  </td>
                  <td className="row-actions">
                    <button type="button" className="icon-button" aria-label={`查看詳細：${event.event_date}`} title="詳細與修改歷史" onClick={() => onOpen(event.id)}>
                      <Icon name="detail" size={18} />
                    </button>
                    {access.content && !isDeleted && (
                      <button type="button" className="icon-button" aria-label={`編輯：${event.event_date}`} title="編輯" onClick={() => startEdit(event)}>
                        <Icon name="edit" size={18} />
                      </button>
                    )}
                    {access.manage && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`${isDeleted ? '還原' : '標記刪除'}：${event.event_date}`}
                        title={isDeleted ? '還原' : '標記刪除'}
                        onClick={() => (isDeleted ? void removeOrRestore(event) : setPendingDelete(event))}
                      >
                        <Icon name={isDeleted ? 'restore' : 'trash'} size={18} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </Block>

      {pendingDelete && (
        <ConfirmDialog
          title="確定要標記刪除這筆事件嗎？"
          message={deleteMessage(pendingDelete.event_date, pendingDelete.what)}
          confirmLabel="標記刪除"
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            void removeOrRestore(target);
          }}
        />
      )}

      {importState && (
        <ImportDialog
          project={ctx.project}
          filename={importState.filename}
          parsed={importState.parsed}
          existingRows={allOwnRows}
          onClose={() => setImportState(null)}
          onImported={onChanged}
        />
      )}
    </>
  );
}

// ---- 可輸入的列 ----

interface EditableRowProps {
  draft: EventDraft;
  categoryListId: string;
  error: string | null;
  onChange: (draft: EventDraft) => void;
  onSubmit: () => void;
  actions: React.ReactNode;
  ownerLabel?: string;
}

/** 表格內輸入用的一列（快速新增與編輯共用）。欄名由表頭提供，輸入框另有 aria-label。 */
function EditableRow({ draft, categoryListId, error, onChange, onSubmit, actions, ownerLabel }: EditableRowProps) {
  const set = (key: keyof EventDraft) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...draft, [key]: e.target.value });
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <>
      <tr className="row-editing">
        <td>
          <input type="date" aria-label="開始日" value={draft.event_date} onChange={set('event_date')} onKeyDown={onEnter} />
        </td>
        <td>
          <input type="date" aria-label="期限" min={draft.event_date} value={draft.due_date} onChange={set('due_date')} onKeyDown={onEnter} />
        </td>
        <td>
          <StatusPair basic={draft.status_basic} agile={draft.status_agile} />
        </td>
        <td>{ownerLabel ?? ''}</td>
        <td>
          <input aria-label="標題" value={draft.title} onChange={set('title')} onKeyDown={onEnter} />
        </td>
        <td>
          <input aria-label="做了什麼" value={draft.what} onChange={set('what')} onKeyDown={onEnter} />
        </td>
        <td>
          <input aria-label="成果" value={draft.result} onChange={set('result')} onKeyDown={onEnter} />
        </td>
        <td>
          <input aria-label="動機" value={draft.motivation} onChange={set('motivation')} onKeyDown={onEnter} />
        </td>
        <td>
          <input aria-label="類別" list={categoryListId} value={draft.category_text} onChange={set('category_text')} onKeyDown={onEnter} />
        </td>
        <td>
          <input aria-label="tag（以逗號分隔）" value={draft.tags_text} onChange={set('tags_text')} onKeyDown={onEnter} />
        </td>
        <td className="row-actions">{actions}</td>
      </tr>
      {error && (
        <tr className="row-error">
          <td colSpan={COLUMNS.length + 1} role="alert">
            {error}
          </td>
        </tr>
      )}
    </>
  );
}

function QuickAddRow({ ctx, categoryListId, onAdded }: { ctx: PanelContext; categoryListId: string; onAdded: () => void }) {
  const [draft, setDraft] = useState<EventDraft>(() => emptyDraft(ctx.today));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    const input = draftToInput(draft, [...ctx.categories]);
    const problems = Object.values(validateEventFields(input, ctx.today));
    if (problems.length > 0) {
      setError(problems.join('；'));
      return;
    }
    setSaving(true);
    try {
      await api.createEvent(ctx.project.id, input);
      setDraft({ ...emptyDraft(draft.event_date) });
      setError(null);
      onAdded();
    } catch (caught) {
      setError(userMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <EditableRow
      draft={draft}
      categoryListId={categoryListId}
      error={error}
      ownerLabel={`${ctx.me.display_name}（新增）`}
      onChange={(next) => {
        setDraft(next);
        setError(null);
      }}
      onSubmit={submit}
      actions={
        <button type="button" className="button button-primary" disabled={saving} onClick={submit}>
          <Icon name="plus" size={16} />
          新增
        </button>
      }
    />
  );
}
