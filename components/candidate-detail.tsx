'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CandidateDetailView, DetailRun, OrderKey, OrderStats } from '@/lib/types';
import { formatDecision } from '@/lib/analysis';
import { pct, valuePreview } from '@/lib/format';
import { DecisionChip, DecisionLegend, DistBar } from '@/components/primitives';
import { StepForensics } from '@/components/step-forensics';
import { normalizeStep } from '@/lib/forensics';

interface CandidateDetailProps {
  studyId: string;
  candidateId: string;
  onClose: () => void;
}

function RunDisclosure({ run }: { run: DetailRun }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="disclosure border-b border-line px-3 last:border-b-0" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="mono text-[12px] muted">#{String(run.runIndex + 1).padStart(2, '0')}</span>
        <DecisionChip decision={run.decision} />
        <span className="ml-auto text-[12px] font-normal muted">{run.steps.length} steps</span>
      </summary>
      {open ? (
        <div className="pb-3 pl-6">
          {run.steps.length === 0 ? (
            <p className="text-[13px] muted">No steps were returned for this run.</p>
          ) : (
            <ol className="space-y-1.5">
              {run.steps.map((step, index) => {
                const view = normalizeStep(step, index);
                return (
                  <li key={index} className="text-[13px] leading-relaxed">
                    <span className="mono mr-2 text-[11px] muted">{index + 1}</span>
                    <span className="mono mr-2 text-[11px] font-semibold">{view.action}</span>
                    <span className="muted">{view.detail}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : null}
    </details>
  );
}

export function CandidateDetail({ studyId, candidateId, onClose }: CandidateDetailProps) {
  const [detail, setDetail] = useState<CandidateDetailView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    (signal: AbortSignal) => {
      setLoading(true);
      setError(null);
      fetch(`/api/studies/${encodeURIComponent(studyId)}/candidates/${encodeURIComponent(candidateId)}`, {
        cache: 'no-store',
        signal,
      })
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
          return data.detail as CandidateDetailView;
        })
        .then((data) => {
          if (!signal.aborted) {
            setDetail(data);
            setLoading(false);
          }
        })
        .catch((err: Error) => {
          if (signal.aborted) return;
          setError(err.message || 'Could not load candidate');
          setLoading(false);
        });
    },
    [studyId, candidateId],
  );

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  if (loading) {
    return (
      <div className="card card-pad" aria-busy="true" aria-live="polite">
        <div className="skeleton h-4 w-28" />
        <div className="skeleton mt-4 h-9 w-64 max-w-full" />
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="skeleton h-40 w-full" />
          <div className="skeleton h-40 w-full" />
        </div>
        <span className="sr-only">Loading candidate detail</span>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="card card-pad" role="alert">
        <div className="notice notice-err">
          <strong>Could not load candidate.</strong> {error ?? 'Unknown error'}
        </div>
        <div className="btn-row mt-4">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const { result, runs, fields, batches } = detail;
  const orderBlocks: Array<{ key: OrderKey; label: string; stats: OrderStats }> = result
    ? [
        { key: 'A', label: 'Order A · stored field order', stats: result.orderA },
        { key: 'B', label: 'Order B · reversed field order', stats: result.orderB },
      ]
    : [];

  return (
    <div className="card card-pad" id="candidate-detail">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="eyebrow">Candidate inspector</div>
          <h3 className="display mt-1 text-[1.7rem] leading-tight">{detail.label}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {result?.orderSensitive ? (
              <span className="badge badge-err">Order-sensitive</span>
            ) : (
              <span className="badge badge-teal">Order-stable</span>
            )}
            {result?.combined.unanimous ? (
              <span className="badge badge-muted">Unanimous across every run</span>
            ) : (
              <span className="badge badge-warn">Moves between runs</span>
            )}
            <span className="badge">{runs.A.length + runs.B.length} runs stored</span>
          </div>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          Close
        </button>
      </div>

      {result ? (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[var(--corner-sm)] border border-line bg-[var(--surface-2)] p-4">
              <div className="eyebrow">Modal share · pooled</div>
              <div className="display tabular mt-2 text-[2.1rem] leading-none">{pct(result.combined.modalShare)}</div>
              <div className="mt-2 text-[13px] muted">
                Most common: {result.combined.modalDecision ? formatDecision(result.combined.modalDecision) : '—'}
              </div>
            </div>
            <div className="rounded-[var(--corner-sm)] border border-line bg-[var(--surface-2)] p-4">
              <div className="eyebrow">Entropy · pooled</div>
              <div className="display tabular mt-2 text-[2.1rem] leading-none">
                {result.combined.entropyBits.toFixed(2)}
              </div>
              <div className="mt-2 text-[13px] muted">bits · 0 = one decision</div>
            </div>
            <div className="rounded-[var(--corner-sm)] border border-line bg-[var(--surface-2)] p-4">
              <div className="eyebrow">Order distance (TV)</div>
              <div className="display tabular mt-2 text-[2.1rem] leading-none">
                {result.tvDistance === null ? '—' : result.tvDistance.toFixed(3)}
              </div>
              <div className="mt-2 text-[13px] muted">0 = identical distributions</div>
            </div>
            <div className="rounded-[var(--corner-sm)] border border-line bg-[var(--surface-2)] p-4">
              <div className="eyebrow">Leading decision</div>
              <div className="mt-3 flex flex-col gap-1.5 text-[13px]">
                <span>
                  A → <b>{result.orderA.modalDecision ? formatDecision(result.orderA.modalDecision) : '—'}</b>
                </span>
                <span>
                  B → <b>{result.orderB.modalDecision ? formatDecision(result.orderB.modalDecision) : '—'}</b>
                </span>
              </div>
              <div className="mt-2 text-[13px] muted">
                {result.orderSensitive ? 'Flips with field order' : 'Same leader in both orders'}
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="rounded-[var(--corner-md)] border border-line p-4 sm:p-5">
              <div className="eyebrow">Decision distribution by field order</div>
              <div className="mt-4 space-y-6">
                {orderBlocks.map(({ key, label, stats }) => (
                  <div key={key}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold">{label}</span>
                      <span className="mono text-[12px] muted">{stats.n} runs</span>
                    </div>
                    <div className="mt-2">
                      <DistBar counts={stats.counts} large label={`${label} distribution`} />
                    </div>
                    <div className="mt-2.5">
                      <DecisionLegend counts={stats.counts} />
                    </div>
                    <div className="mt-2 text-[13px] muted">
                      Mode <b className="text-ink">{stats.modalDecision ? formatDecision(stats.modalDecision) : '—'}</b> ·
                      modal share <b className="text-ink">{pct(stats.modalShare)}</b> · entropy{' '}
                      <b className="text-ink">{stats.entropyBits.toFixed(2)} bits</b>
                      {stats.unanimous ? ' · unanimous' : ''}
                    </div>
                    {batches[key] ? (
                      batches[key]!.status === 'ok' ? (
                        <div className="mono mt-2 text-[11px] uppercase tracking-[0.06em] muted">
                          Batch: {batches[key]!.runs_returned}/{batches[key]!.runs_requested} runs ·{' '}
                          {batches[key]!.latency_ms ?? '—'} ms · HTTP {batches[key]!.http_status ?? '—'}
                        </div>
                      ) : (
                        <div className="notice notice-err mt-3">
                          <strong>Batch failed.</strong> {batches[key]!.error ?? 'Unknown error'}
                        </div>
                      )
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-[var(--corner-md)] border border-line p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="eyebrow">Fields sent with this candidate</span>
                <span className="mono text-[11px] muted">{Object.keys(fields).length} keys</span>
              </div>
              <div className="mt-3">
                {Object.entries(fields).map(([key, value]) => (
                  <div className="kv-row" key={key}>
                    <span className="kv-key">{key}</span>
                    <span className="kv-val">{valuePreview(value)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[13px] muted">
                Keys are listed in stored order; Order B sends the same values with the key sequence reversed. The
                request template decides where they land in the payload.
              </p>
            </div>
          </div>

          <div className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="eyebrow" id="forensics-title">
                Step forensics · where runs diverge
              </span>
              <span className="text-[13px] muted">Aligned by action sequence · checked against stored fields</span>
            </div>
            <div className="mt-3">
              <StepForensics forensics={detail.forensics} />
            </div>
          </div>

          <div className="mt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="eyebrow">Run log · every stored run and its steps</span>
              <span className="text-[13px] muted">Open a run to read the agent’s steps</span>
            </div>
            <div className="mt-3 grid gap-6 lg:grid-cols-2">
              {(['A', 'B'] as const).map((orderKey) => (
                <div key={orderKey}>
                  <div className="mb-1 text-[13px] font-semibold">
                    Order {orderKey} {orderKey === 'A' ? '· stored' : '· reversed'}{' '}
                    <span className="mono text-[12px] font-normal muted">({runs[orderKey].length} runs)</span>
                  </div>
                  {runs[orderKey].length === 0 ? (
                    <div className="rounded-[var(--corner-sm)] border border-dashed border-line p-4 text-[13px] muted">
                      No runs stored for this order.
                    </div>
                  ) : (
                    <div className="max-h-[420px] overflow-y-auto rounded-[var(--corner-sm)] border border-line">
                      {runs[orderKey].map((run) => (
                        <RunDisclosure key={run.runIndex} run={run} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="mt-4 text-[14px] muted">No aggregated result is available for this candidate.</p>
      )}
      <div className="mono mt-5 text-[11px] uppercase tracking-[0.06em] muted">
        Candidate snapshot frozen at study creation · id {detail.candidateId}
      </div>
    </div>
  );
}
