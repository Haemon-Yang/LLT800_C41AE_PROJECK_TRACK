import { useId } from 'react';
import { Icon } from './Icon';
import { MultiSelect } from './MultiSelect';
import type { Filters } from '../lib/filters';
import type { Profile } from '../types';

interface FilterBarProps {
  filters: Filters;
  users: readonly Profile[];
  /** 「我的工作」只看自己，不顯示人員篩選。 */
  hidePeople?: boolean;
  categoryOptions: readonly string[];
  tagOptions: readonly string[];
  isDefault: boolean;
  refreshing: boolean;
  onChange: (filters: Filters) => void;
  onClear: () => void;
  onRefresh: () => void;
}

export function FilterBar({
  filters,
  users,
  hidePeople = false,
  categoryOptions,
  tagOptions,
  isDefault,
  refreshing,
  onChange,
  onClear,
  onRefresh,
}: FilterBarProps) {
  const id = useId();
  const reversed = filters.to < filters.from;

  return (
    <form className="filter-bar" aria-label="篩選" onSubmit={(event) => event.preventDefault()}>
      <div className="filter-field">
        <label htmlFor={`${id}-from`}>起日</label>
        <input
          id={`${id}-from`}
          type="date"
          value={filters.from}
          onChange={(e) => e.target.value !== '' && onChange({ ...filters, from: e.target.value })}
        />
      </div>
      <div className="filter-field">
        <label htmlFor={`${id}-to`}>迄日</label>
        <input
          id={`${id}-to`}
          type="date"
          value={filters.to}
          onChange={(e) => e.target.value !== '' && onChange({ ...filters, to: e.target.value })}
        />
      </div>
      {!hidePeople && (
        <div className="filter-field">
          <span className="filter-label">人員</span>
          <MultiSelect
            label="選擇人員"
            options={users.map((u) => ({ value: u.id, label: u.display_name }))}
            selected={filters.user_ids}
            onChange={(user_ids) => onChange({ ...filters, user_ids })}
          />
        </div>
      )}
      <div className="filter-field">
        <span className="filter-label">類別</span>
        <MultiSelect
          label="選擇類別"
          options={categoryOptions.map((name) => ({ value: name, label: name }))}
          selected={filters.categories}
          onChange={(categories) => onChange({ ...filters, categories })}
        />
      </div>
      <div className="filter-field">
        <span className="filter-label">tag</span>
        <MultiSelect
          label="選擇 tag"
          options={tagOptions.map((name) => ({ value: name, label: name }))}
          selected={filters.tags}
          onChange={(tags) => onChange({ ...filters, tags })}
        />
      </div>
      <div className="filter-field filter-field-grow">
        <label htmlFor={`${id}-text`}>搜尋文字</label>
        <input
          id={`${id}-text`}
          type="search"
          placeholder="做了什麼、成果、動機"
          value={filters.text}
          onChange={(e) => onChange({ ...filters, text: e.target.value })}
        />
      </div>
      <label className="check-row filter-check">
        <input
          type="checkbox"
          checked={filters.show_deleted}
          onChange={(e) => onChange({ ...filters, show_deleted: e.target.checked })}
        />
        顯示自己已刪除的事件
      </label>
      <div className="filter-actions">
        <button type="button" className="button" onClick={onClear} disabled={isDefault}>
          清除篩選
        </button>
        <button type="button" className="button" onClick={onRefresh} disabled={refreshing}>
          <Icon name="refresh" size={16} />
          {refreshing ? '更新中…' : '重新整理'}
        </button>
      </div>
      {reversed && (
        <p className="field-error filter-warning" role="alert">
          迄日早於起日，目前以起日當作迄日查詢。
        </p>
      )}
    </form>
  );
}
