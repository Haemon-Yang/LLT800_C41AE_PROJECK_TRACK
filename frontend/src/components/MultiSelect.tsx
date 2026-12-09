import { useEffect, useRef } from 'react';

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

/** 可多選的下拉清單（原生 details + checkbox，鍵盤可操作）。點到外面或按 Esc 會關閉。 */
export function MultiSelect({ label, options, selected, onChange }: MultiSelectProps) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeIfOutside(event: PointerEvent) {
      const el = ref.current;
      if (el?.open && event.target instanceof Node && !el.contains(event.target)) el.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && ref.current?.open) ref.current.open = false;
    }
    document.addEventListener('pointerdown', closeIfOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }

  return (
    <details className="multi-select" ref={ref}>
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
