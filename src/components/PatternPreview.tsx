import { TRACKS, TRACK_IDS, type Pattern } from "@/lib/types";

interface PatternPreviewProps {
  pattern: Pattern;
  steps: number;
  variant?: "dark" | "light";
  showLabels?: boolean;
}

/** Compact, crisp pattern preview used in the scanner panel. */
export function PatternPreview({
  pattern,
  steps,
  variant = "dark",
  showLabels = true,
}: PatternPreviewProps) {
  const safeSteps = Math.max(4, Math.round(steps));
  const groups = Math.ceil(safeSteps / 4);

  return (
    <div className={`mini-pattern mini-pattern--${variant}`} aria-hidden="true">
      {TRACK_IDS.map((id, row) => (
        <div className="mini-row" key={id}>
          {showLabels ? <span className="mini-name">{TRACKS[row].name}</span> : null}
          <div
            className="mini-groups"
            style={{ gridTemplateColumns: `repeat(${groups}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: groups }).map((_, group) => (
              <div className="mini-group" key={group}>
                {Array.from({ length: 4 }).map((_, offset) => {
                  const step = group * 4 + offset;
                  if (step >= safeSteps) return null;
                  const active = Boolean(pattern[id]?.[step]);
                  return (
                    <span
                      key={step}
                      className={`mini-cell ${active ? "is-active" : ""}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
