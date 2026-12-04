interface Option {
  value: string;
  label: string;
}

interface MultiSelectProps {
  label: string;
  options: readonly Option[];
  selected: readonly string[];
  onChange: (selected: string[]) => void;
}

/** 可多選的下拉清單（原生 details + checkbox，鍵盤可操作）。 */
export function MultiSelect({ label, options, selected, onChange }: MultiSelectProps) {
  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }

  return (
    <details className="multi-select">
      <summary>
        {label}
        {selected.length > 0 && <span className="multi-count">{selected.length}</span>}
      </summary>
      <div className="multi-panel" role="group" aria-label={label}>
        {options.length === 0 && <p className="muted">沒有選項</p>}
        {options.map((option) => (
          <label key={option.value} className="check-row">
            <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </details>
  );
}
