import '../assign_graph.css';
import { focusMatchesPair, sameFocus, type GraphEdge, type GraphFocus, type GraphNode } from '../lib/assignments';
import { Icon } from './Icon';

const NODE_HEIGHT = 64;
const NODE_GAP = 14;

interface AssignGraphProps {
  assigners: readonly GraphNode[];
  assignees: readonly GraphNode[];
  edges: readonly GraphEdge[];
  nameOf: (id: string) => string;
  /** 已選的聚焦點（可多選）。 */
  focus: readonly GraphFocus[];
  onToggle: (focus: GraphFocus) => void;
}

function centerY(index: number): number {
  return index * (NODE_HEIGHT + NODE_GAP) + NODE_HEIGHT / 2;
}

function Person({
  node,
  name,
  side,
  active,
  dimmed,
  onClick,
}: {
  node: GraphNode;
  name: string;
  side: 'assigner' | 'assignee';
  active: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  const total = node.count;
  const label = side === 'assigner' ? `${name} 指派出去 ${total} 筆` : `${name} 被指派 ${total} 筆`;
  return (
    <button
      type="button"
      className={`graph-node graph-node-${side}${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
      style={{ height: NODE_HEIGHT }}
      aria-pressed={active}
      aria-label={`${label}，點一下只看這些`}
      onClick={onClick}
    >
      <span className="assign-avatar" aria-hidden="true">
        {name.slice(0, 1)}
      </span>
      <span className="graph-node-body">
        <span className="graph-node-name">{name}</span>
        <span className="graph-node-meta">
          <span>{side === 'assigner' ? '指派出去' : '被指派'} {total}</span>
          {node.overdue > 0 && (
            <span className="graph-node-overdue">
              <Icon name="alert" size={12} />
              逾期 {node.overdue}
            </span>
          )}
        </span>
        <span className="graph-stack" aria-hidden="true">
          <span className="graph-stack-done" style={{ flex: node.basic.done }} />
          <span className="graph-stack-doing" style={{ flex: node.basic.doing }} />
          <span className="graph-stack-todo" style={{ flex: node.basic.todo }} />
        </span>
      </span>
    </button>
  );
}

/** 左邊是指派人、右邊是被指派人，連線粗細是筆數；點人或連線，下方時間軸與清單只看相關事項。 */
export function AssignGraph({ assigners, assignees, edges, nameOf, focus, onToggle }: AssignGraphProps) {
  const byName = (a: GraphNode, b: GraphNode) => nameOf(a.id).localeCompare(nameOf(b.id), 'zh-TW');
  const left = [...assigners].sort(byName);
  const right = [...assignees].sort(byName);
  const height = Math.max(left.length, right.length) * (NODE_HEIGHT + NODE_GAP) - NODE_GAP;
  const leftIndex = new Map(left.map((n, i) => [n.id, i]));
  const rightIndex = new Map(right.map((n, i) => [n.id, i]));

  const picked = focus.length > 0;
  const edgeActive = (e: GraphEdge) => !picked || focus.some((f) => focusMatchesPair(f, e.assigner, e.assignee));
  const involvedLeft = new Set(edges.filter(edgeActive).map((e) => e.assigner));
  const involvedRight = new Set(edges.filter(edgeActive).map((e) => e.assignee));
  const isOn = (f: GraphFocus) => focus.some((x) => sameFocus(x, f));

  return (
    <div className="graph" style={{ height }}>
      <div className="graph-col graph-col-left">
        {left.map((node) => (
          <Person
            key={node.id}
            node={node}
            name={nameOf(node.id)}
            side="assigner"
            active={isOn({ assigner: node.id })}
            dimmed={picked && !involvedLeft.has(node.id)}
            onClick={() => onToggle({ assigner: node.id })}
          />
        ))}
      </div>
      <div className="graph-links">
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {edges.map((edge) => {
            const y1 = centerY(leftIndex.get(edge.assigner) ?? 0);
            const y2 = centerY(rightIndex.get(edge.assignee) ?? 0);
            const width = Math.min(3 + edge.count * 2, 16);
            const active = edgeActive(edge);
            return (
              <path
                key={`${edge.assigner}-${edge.assignee}`}
                d={`M0 ${y1} C 50 ${y1}, 50 ${y2}, 100 ${y2}`}
                className={`graph-edge${edge.overdue > 0 ? ' has-overdue' : ''}${active ? '' : ' is-dimmed'}`}
                style={{ strokeWidth: width }}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {edges.map((edge) => {
          const y1 = centerY(leftIndex.get(edge.assigner) ?? 0);
          const y2 = centerY(rightIndex.get(edge.assignee) ?? 0);
          const next = { assigner: edge.assigner, assignee: edge.assignee };
          const pressed = isOn(next);
          return (
            <button
              key={`${edge.assigner}-${edge.assignee}`}
              type="button"
              className={`graph-edge-label${edge.overdue > 0 ? ' has-overdue' : ''}${edgeActive(edge) ? '' : ' is-dimmed'}`}
              style={{ top: (y1 + y2) / 2 }}
              aria-pressed={pressed}
              aria-label={`${nameOf(edge.assigner)} 指派給 ${nameOf(edge.assignee)}：${edge.count} 筆${edge.overdue > 0 ? `，其中 ${edge.overdue} 筆逾期` : ''}，點一下只看這些`}
              onClick={() => onToggle(next)}
            >
              {edge.count}
              {edge.overdue > 0 && <Icon name="alert" size={11} />}
            </button>
          );
        })}
        {edges.map((edge) => {
          const size = Math.min(3 + edge.count * 2, 16) + 10;
          return (
            <span
              key={`head-${edge.assigner}-${edge.assignee}`}
              className={`graph-head${edge.overdue > 0 ? ' has-overdue' : ''}${edgeActive(edge) ? '' : ' is-dimmed'}`}
              style={{ top: centerY(rightIndex.get(edge.assignee) ?? 0), width: size, height: size }}
              aria-hidden="true"
            />
          );
        })}
      </div>
      <div className="graph-col graph-col-right">
        {right.map((node) => (
          <Person
            key={node.id}
            node={node}
            name={nameOf(node.id)}
            side="assignee"
            active={isOn({ assignee: node.id })}
            dimmed={picked && !involvedRight.has(node.id)}
            onClick={() => onToggle({ assignee: node.id })}
          />
        ))}
      </div>
    </div>
  );
}
