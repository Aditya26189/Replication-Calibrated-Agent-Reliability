'use client';

import type { CSSProperties } from 'react';
import type { CandidateResult } from '@/lib/types';
import { decisionTone, formatDecision } from '@/lib/analysis';
import { formatCount } from '@/lib/format';

interface SpecimenSheetProps {
  candidates: CandidateResult[];
  runsByCandidate: Record<string, { A: string[]; B: string[] }>;
  selectedId: string | null;
  onSelect: (candidateId: string) => void;
}

function splitLabel(label: string, candidateId: string): { id: string; name: string } {
  const prefix = `${candidateId} · `;
  if (label.startsWith(prefix)) return { id: candidateId, name: label.slice(prefix.length) };
  const index = label.indexOf(' · ');
  if (index >= 0) return { id: label.slice(0, index), name: label.slice(index + 3) };
  return { id: candidateId, name: label };
}

function describeCounts(counts: Record<string, number>): string {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries.map(([d, c]) => `${formatDecision(d)} ${formatCount(c)}`).join(', ');
}

export function SpecimenSheet({ candidates, runsByCandidate, selectedId, onSelect }: SpecimenSheetProps) {
  const maxRuns = Math.max(
    1,
    ...Object.values(runsByCandidate).map((r) => Math.max(r.A.length, r.B.length)),
  );
  const stripStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${maxRuns}, minmax(0, 1fr)) 12px repeat(${maxRuns}, minmax(0, 1fr))`,
  };

  return (
    <div
      className="sheet-scroll hide-scrollbar"
      tabIndex={0}
      role="region"
      aria-label="Specimen sheet of every run; scroll horizontally to see both field orders"
    >
      <div className="sheet">
        <div className="sheet-head" aria-hidden="true">
          <span className="eyebrow" style={{ fontSize: '0.625rem' }}>
            Candidate
          </span>
          <div className="sheet-head-strips" style={stripStyle}>
            <span style={{ gridColumn: `1 / span ${maxRuns}` }}>Order A · stored field order</span>
            <span style={{ gridColumn: `${maxRuns + 2} / span ${maxRuns}` }}>Order B · reversed field order</span>
          </div>
        </div>
        {candidates.map((candidate, rowIndex) => {
          const runs = runsByCandidate[candidate.candidateId] ?? { A: [], B: [] };
          const { id, name } = splitLabel(candidate.label, candidate.candidateId);
          const description = `${candidate.label}. Order A: ${describeCounts(candidate.orderA.counts) || 'no runs'}. Order B: ${
            describeCounts(candidate.orderB.counts) || 'no runs'
          }.${candidate.orderSensitive ? ' The leading decision flips between field orders.' : ''}`;
          const rowStyle = { '--row': Math.min(rowIndex, 40) } as CSSProperties;
          return (
            <button
              type="button"
              key={candidate.candidateId}
              className="sheet-row"
              style={rowStyle}
              aria-pressed={selectedId === candidate.candidateId}
              aria-label={description}
              title={description}
              onClick={() => onSelect(candidate.candidateId)}
            >
              <span className="sheet-label">
                <span className="sheet-id">{id}</span>
                <span className="sheet-name">{name}</span>
              </span>
              <span className="sheet-strips" style={stripStyle} aria-hidden="true">
                {Array.from({ length: maxRuns }, (_, i) => {
                  const decision = runs.A[i];
                  return decision ? (
                    <span key={`a-${i}`} className={`cell tone-${decisionTone(decision)}`} />
                  ) : (
                    <span key={`a-${i}`} className="cell cell-empty" />
                  );
                })}
                <span />
                {Array.from({ length: maxRuns }, (_, i) => {
                  const decision = runs.B[i];
                  return decision ? (
                    <span key={`b-${i}`} className={`cell tone-${decisionTone(decision)}`} />
                  ) : (
                    <span key={`b-${i}`} className="cell cell-empty" />
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
