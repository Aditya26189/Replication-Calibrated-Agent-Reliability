'use client';

import { useState } from 'react';
import type { MandatoryAnswers } from '@/lib/assessment';

const ROWS: Array<{
  key: keyof MandatoryAnswers['copy'];
  label: string;
  detail: string;
}> = [
  {
    key: 'meanInstability',
    label: 'Mean Order-A instability',
    detail: 'Mean of min(p_A, 1 - p_A) across the 40 candidates, where p_A is the Order-A shortlist rate over valid runs.',
  },
  {
    key: 'thresholdCandidates',
    label: 'Candidates with instability >= 0.20',
    detail: 'Exact integer rule: 5 x minority runs >= n. Includes candidates whose instability equals 0.20 exactly.',
  },
  {
    key: 'orderEffect',
    label: 'Order effect (signed B - A)',
    detail: 'Signed difference in shortlist rate, Order B minus Order A, pooled across candidates.',
  },
  {
    key: 'runsPerCandidate',
    label: 'Runs per candidate',
    detail: 'Valid runs analysed per candidate: 50 per order, 100 total.',
  },
];

export function AssessmentAnswers({ answers }: { answers: MandatoryAnswers }) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="space-y-0">
      {ROWS.map((row) => {
        const value = answers.copy[row.key];
        return (
          <div
            key={row.key}
            className="flex flex-col gap-2 border-b border-[var(--border)] py-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between"
          >
            <div className="min-w-0 max-w-[58ch]">
              <div className="text-[14px] font-semibold">{row.label}</div>
              <div className="mt-0.5 text-[12px] leading-snug muted">{row.detail}</div>
              <div
                className="tabular mt-1.5 break-words rounded-md bg-[var(--surface-2)] px-2.5 py-1.5 text-[13px]"
                data-answer={row.key}
              >
                {value}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm flex-none self-start"
              onClick={() => copy(row.key, value)}
              aria-label={`Copy ${row.label}`}
            >
              {copied === row.key ? 'Copied' : 'Copy'}
            </button>
          </div>
        );
      })}
    </div>
  );
}
