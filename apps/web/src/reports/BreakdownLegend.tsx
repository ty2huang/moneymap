import type { Group, Segment } from "@moneymap/client/reports/breakdown";
import { focusIfLost } from "../ui/focus";
import { PlainList } from "../ui/PlainList";

export interface SegmentGroup {
  id: Group;
  label: string;
  segments: readonly Segment[];
}

interface Props {
  groups: readonly SegmentGroup[];
  // The one that was last on its own, which gets focus back.
  lastId: string | null;
  // To see one on its own. Left out while one is.
  onChoose: ((id: string) => void) | undefined;
}

export const BreakdownLegend = ({ groups, lastId, onChoose }: Props) => (
  <div className="breakdown-legend">
    {groups.map(({ id, label, segments }) => (
      <div key={id} className="legend-group">
        {groups.length > 1 && <span className="legend-label">{label}</span>}
        <PlainList className="legend-items">
          {segments.map(({ row, color, isOther }) => {
            const swatch = <span className="swatch" style={{ background: color }} />;
            return (
              <li key={row.id}>
                {onChoose && !isOther ? (
                  <button
                    type="button"
                    className="legend-item"
                    title={`Show only ${row.label}`}
                    ref={row.id === lastId ? focusIfLost : null}
                    onClick={() => onChoose(row.id)}
                  >
                    {swatch}
                    {row.label}
                  </button>
                ) : (
                  <span className="legend-item">
                    {swatch}
                    {isOther ? `${row.label} (${row.rows.length} more)` : row.label}
                  </span>
                )}
              </li>
            );
          })}
        </PlainList>
      </div>
    ))}
    {onChoose && <span className="legend-hint">Click a category to see it on its own</span>}
  </div>
);
