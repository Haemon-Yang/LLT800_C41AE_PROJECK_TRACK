import { agileStyle, basicStyle, type StatusStyle } from '../lib/assignments';
import type { AgileStatus, BasicStatus } from '../types';
import { Icon } from './Icon';

/** 狀態標籤：圖示加文字，不只靠顏色區分。 */
export function StatusBadge({ style, prefix }: { style: StatusStyle<string>; prefix?: string }) {
  return (
    <span className="status-chip" style={{ '--chip': style.color } as React.CSSProperties}>
      <Icon name={style.icon} size={14} />
      {prefix && <span className="status-chip-prefix">{prefix}</span>}
      {style.label}
    </span>
  );
}

/** 事件的兩個狀態並排。 */
export function StatusPair({ basic, agile }: { basic: BasicStatus; agile: AgileStatus }) {
  return (
    <span className="status-pair">
      <StatusBadge style={basicStyle(basic)} />
      <StatusBadge style={agileStyle(agile)} />
    </span>
  );
}
