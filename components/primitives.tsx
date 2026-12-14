import { decisionTone, formatDecision } from '@/lib/analysis';
import { formatCount, pct } from '@/lib/format';

interface DistBarProps {
  counts: Record<string, number>;
  large?: boolean;
  label?: string;
}

export function DistBar({ counts, large = false, label }: DistBarProps) {
  const entries = Object.entries(counts).filter(([, count]) => count > 0);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) {
    return <div className={`dist-bar ${large ? 'dist-bar-lg' : ''}`} aria-hidden="true" />;
  }
  return (
    <div
      className={`dist-bar ${large ? 'dist-bar-lg' : ''}`}
      role="img"
      aria-label={
        label ??
        entries
          .map(([d, count]) => `${formatDecision(d)} ${pct(count / total)}`)
          .join(', ')
      }
    >
      {entries.map(([decision, count]) => (
        <span
          key={decision}
          className={`dist-seg tone-${decisionTone(decision)}`}
          style={{ flexGrow: count }}
          title={`${formatDecision(decision)} · ${formatCount(count)}`}
        />
      ))}
    </div>
  );
}

export function DecisionLegend({ counts }: { counts: Record<string, number> }) {
  const entries = Object.entries(counts).filter(([, count]) => count > 0);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (entries.length === 0) return null;
  return (
    <div className="legend">
      {entries.map(([decision, count]) => (
        <span className="legend-item" key={decision}>
          <span className={`swatch tone-${decisionTone(decision)}`} aria-hidden="true" />
          {formatDecision(decision)} <b>{formatCount(count)}</b>
          <span aria-hidden="true">·</span> {pct(total ? count / total : 0, 0)}
        </span>
      ))}
    </div>
  );
}

export function DecisionChip({ decision }: { decision: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium">
      <span className={`swatch tone-${decisionTone(decision)}`} aria-hidden="true" />
      {formatDecision(decision)}
    </span>
  );
}
