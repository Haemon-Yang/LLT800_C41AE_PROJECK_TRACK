import { AGILE_STATUSES, BASIC_STATUSES, isDefaultAssignFilters, type AssignFilters } from '../lib/assignments';
import type { Member } from '../types';
import { MultiSelect } from './MultiSelect';

interface AssignFilterBarProps {
  filters: AssignFilters;
  users: readonly Member[];
  onChange: (filters: AssignFilters) => void;
  onClear: () => void;
}

/** 與其他檢視的篩選列相同的樣式；期間是「事項的開始到期限與這段期間有重疊」。 */
export function AssignFilterBar({ filters, users, onChange, onClear }: AssignFilterBarProps) {
  const people = users.map((u) => ({ value: u.id, label: u.display_name }));
  const reversed =
    (filters.from !== '' && filters.to !== '' && filters.to < filters.from) ||
    (filters.assigned_from !== '' && filters.assigned_to !== '' && filters.assigned_to < filters.assigned_from);
  return (
    <form className="filter-bar" aria-label="指派篩選" onSubmit={(event) => event.preventDefault()}>
      <div className="filter-field">
        <label htmlFor="assign-filter-assigned-from">指派日 起</label>
        <input id="assign-filter-assigned-from" type="date" value={filters.assigned_from} onChange={(e) => onChange({ ...filters, assigned_from: e.target.value })} />
      </div>
      <div className="filter-field">
        <label htmlFor="assign-filter-assigned-to">指派日 迄</label>
        <input id="assign-filter-assigned-to" type="date" value={filters.assigned_to} onChange={(e) => onChange({ ...filters, assigned_to: e.target.value })} />
      </div>
      <div className="filter-field">
        <label htmlFor="assign-filter-from">事項期間 起</label>
        <input id="assign-filter-from" type="date" value={filters.from} onChange={(e) => onChange({ ...filters, from: e.target.value })} />
      </div>
      <div className="filter-field">
        <label htmlFor="assign-filter-to">事項期間 迄</label>
        <input id="assign-filter-to" type="date" value={filters.to} onChange={(e) => onChange({ ...filters, to: e.target.value })} />
      </div>
      <div className="filter-field">
        <span className="filter-label">指派人</span>
        <MultiSelect label="選擇指派人" options={people} selected={filters.assigner_ids} onChange={(assigner_ids) => onChange({ ...filters, assigner_ids })} />
      </div>
      <div className="filter-field">
        <span className="filter-label">被指派人</span>
        <MultiSelect label="選擇被指派人" options={people} selected={filters.assignee_ids} onChange={(assignee_ids) => onChange({ ...filters, assignee_ids })} />
      </div>
      <div className="filter-field">
        <span className="filter-label">Basic 狀態</span>
        <MultiSelect
          label="選擇 Basic"
          options={BASIC_STATUSES.map((st) => ({ value: st.id, label: st.label }))}
          selected={filters.basic}
          onChange={(basic) => onChange({ ...filters, basic: basic as AssignFilters['basic'] })}
        />
      </div>
      <div className="filter-field">
        <span className="filter-label">Agile 狀態</span>
        <MultiSelect
          label="選擇 Agile"
          options={AGILE_STATUSES.map((st) => ({ value: st.id, label: st.label }))}
          selected={filters.agile}
          onChange={(agile) => onChange({ ...filters, agile: agile as AssignFilters['agile'] })}
        />
      </div>
      <div className="filter-field filter-field-grow">
        <label htmlFor="assign-filter-text">搜尋文字</label>
        <input id="assign-filter-text" type="search" placeholder="事項名稱、內容" value={filters.text} onChange={(e) => onChange({ ...filters, text: e.target.value })} />
      </div>
      <div className="filter-actions">
        <button type="button" className="button" onClick={onClear} disabled={isDefaultAssignFilters(filters)}>
          清除篩選
        </button>
      </div>
      {reversed && (
        <p className="field-error filter-warning" role="alert">
          迄日早於起日，不會有符合的事項。
        </p>
      )}
    </form>
  );
}
