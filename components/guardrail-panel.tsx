'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatDecision } from '@/lib/analysis';
import { formatCount, pct } from '@/lib/format';
import type { GuardrailApiResponse, GuardrailReason } from '@/lib/types';

const REASON_ORDER: GuardrailReason[] = ['insufficient_runs', 'unanimity', 'order_disagreement', 'evidence'];

const REASON_LABELS: Record<GuardrailReason, string> = {
  insufficient_runs: 'Too few stored runs to sample',
  unanimity: 'Sampled runs fail the k-of-n threshold',
  order_disagreement: 'Order A and Order B disagree',
  evidence: 'Evidence gate failed',
};

const REASON_SHORT: Record<GuardrailReason, string> = {
  insufficient_runs: 'too few runs',
  unanimity: 'not unanimous enough',
  order_disagreement: 'orders disagree',
  evidence: 'evidence gate',
};

function StatTile({ value, label, note }: { value: string; label: string; note: string }) {
  return (
    <div className="min-w-0">
      <div className="display text-[1.7rem] leading-none tabular">{value}</div>
      <div className="eyebrow mt-1.5">{label}</div>
      <div className="mt-1 text-[12px] leading-snug muted">{note}</div>
    </div>
  );
}

export function GuardrailPanel({ studyId, runsPerOrder }: { studyId: string; runsPerOrder: number }) {
  const initialN = Math.max(1, Math.min(3, runsPerOrder));
  const [n, setN] = useState(initialN);
  const [k, setK] = useState(initialN);
  const [gate, setGate] = useState(true);
  const [data, setData] = useState<GuardrailApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showRouting, setShowRouting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const query = new URLSearchParams({ n: String(n), k: String(k), gate: gate ? '1' : '0' });
    fetch(`/api/studies/${encodeURIComponent(studyId)}/guardrail?${query.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json()) as GuardrailApiResponse | { error?: string };
        if (!res.ok) throw new Error((body as { error?: string }).error ?? `Guardrail request failed (${res.status})`);
        return body as GuardrailApiResponse;
      })
      .then((body) => {
        setData(body);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Guardrail request failed');
        setLoading(false);
      });
    return () => controller.abort();
  }, [studyId, n, k, gate]);

  const sampleSizes = useMemo(() => {
    const values = [1, 2, 3, 5, 10, 25, runsPerOrder, n]
      .filter((v) => v >= 1 && v <= runsPerOrder)
      .sort((a, b) => a - b);
    return [...new Set(values)];
  }, [runsPerOrder, n]);

  const changeN = (value: number) => {
    setN(value);
    setK((prev) => Math.min(prev, value));
  };

  const applyConfig = (sampleSize: number, minAgree: number) => {
    setN(sampleSize);
    setK(minAgree);
  };

  const before = data?.before;
  const selected = data?.selected;
  const metrics = selected?.metrics;

  return (
    <section id="guardrail" className="section-gap" aria-labelledby="guardrail-title">
      <div className="card card-pad">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-[62ch]">
            <div className="eyebrow">Deterministic guardrail</div>
            <h2 id="guardrail-title" className="display mt-2 text-[1.9rem] leading-tight">
              Can a cheap check fix the instability?
            </h2>
            <p className="lead mt-3 text-[15px]">
              The rule reads only the first <b>{n}</b> discovery runs per field order. It auto-approves a candidate when
              Order A and Order B agree, each order&apos;s leading decision appears at least <b>{k}</b> of <b>{n}</b>{' '}
              times, and the evidence gate passes: fields are present, every sampled run has steps, the trace passes the
              structural check (read, weigh and decide steps, and the decide token matches the decision), and no step
              claims something the candidate&apos;s fields do not support. Everything else is routed to human review.
            </p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-[320px]">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Sample size (n)
                <select
                  className="select"
                  value={n}
                  aria-label="Sample size per order"
                  onChange={(event) => changeN(Number(event.target.value))}
                >
                  {sampleSizes.map((value) => (
                    <option key={value} value={value}>
                      {value} runs / order
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Agreement (k)
                <select
                  className="select"
                  value={Math.min(k, n)}
                  aria-label="Required agreeing runs"
                  onChange={(event) => setK(Number(event.target.value))}
                >
                  {Array.from({ length: n }, (_, index) => index + 1).map((value) => (
                    <option key={value} value={value}>
                      {value} of {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={gate}
                onChange={(event) => setGate(event.target.checked)}
              />
              Evidence gate (fields, structural trace check, claims)
            </label>
          </div>
        </div>

        {error ? (
          <p className="notice notice-err mt-5" role="alert">
            {error}
          </p>
        ) : null}
        {loading && !data ? <p className="notice notice-info mt-5">Computing guardrail evaluation…</p> : null}
        {loading && data ? <p className="mt-4 text-[12px] muted">Updating evaluation…</p> : null}

        {data && before && selected && metrics ? (
          <>
            <div className="mt-6 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[var(--corner-md)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
                <div className="eyebrow">Before · raw agent, all stored runs</div>
                <div className="mt-3 grid gap-4 sm:grid-cols-3">
                  <StatTile
                    value={pct(before.consensusAgreement)}
                    label="Consensus agreement"
                    note="Mean share of runs on each candidate’s pooled most common decision"
                  />
                  <StatTile
                    value={pct(before.orderAgreementRate)}
                    label="Order agreement"
                    note={`${before.orderAgreeingCount} of ${before.orderComparisonCount} candidates lead the same in both orders`}
                  />
                  <StatTile
                    value={pct(before.unanimousCandidateRate)}
                    label="Unanimous candidates"
                    note={`${before.unanimousCandidateCount} of ${before.candidatesWithRuns} give one decision in every run`}
                  />
                </div>
                <p className="mt-4 text-[12px] muted">
                  {formatCount(before.totalRuns)} stored runs across {before.candidatesWithRuns} of{' '}
                  {before.totalCandidates} candidates.
                </p>
              </div>

              <div className="rounded-[var(--corner-md)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
                <div className="eyebrow">
                  After · {selected.config.minAgree} of {selected.config.sampleSize} guardrail
                  {selected.config.evidenceGate ? ' with evidence gate' : ' without evidence gate'}
                </div>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <StatTile
                    value={pct(metrics.coverage)}
                    label="Auto-decided"
                    note={`${metrics.autoDecided} of ${metrics.totalCandidates} candidates`}
                  />
                  <StatTile
                    value={pct(metrics.reviewShare)}
                    label="Routed to review"
                    note={`${metrics.reviewCount} of ${metrics.totalCandidates} candidates`}
                  />
                  <StatTile
                    value={metrics.autoAccuracy === null ? '—' : pct(metrics.autoAccuracy)}
                    label={
                      data.referenceSource === 'held_out' ? 'Held-out reference agreement' : 'Same-sample agreement'
                    }
                    note={
                      data.referenceSource === 'held_out'
                        ? `${metrics.autoCorrect} of ${metrics.autoDecided} auto decisions match the consensus of disjoint replication runs`
                        : `${metrics.autoCorrect} of ${metrics.autoDecided} auto decisions match pooled consensus of the same sampled runs (optimistic)`
                    }
                  />
                  <StatTile
                    value={pct(metrics.consistentShare)}
                    label={data.referenceSource === 'held_out' ? 'Consistent share (held-out)' : 'Consistent share (optimistic)'}
                    note={`${metrics.autoCorrect} of ${metrics.totalCandidates} auto-decided and matching consensus`}
                  />
                </div>
                <div className="mt-4 border-t border-[var(--border)] pt-3">
                  <div className="eyebrow">Why candidates go to review</div>
                  <ul className="mt-2 grid gap-1.5 text-[13px]">
                    {REASON_ORDER.map((reason) => (
                      <li key={reason} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                        <span>{REASON_LABELS[reason]}</span>
                        <span className="tabular font-semibold">{metrics.reviewReasons[reason]}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[12px] muted">
                    One candidate can fail more than one check, so these counts can sum above the review total.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-7">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="display text-[1.35rem] leading-tight">
                  Consistency, coverage and agreement trade-offs
                </h3>
                <span className="text-[12px] muted">
                  Evidence gate {selected.config.evidenceGate ? 'on' : 'off'} for every row; click Apply to test a rule.
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                      <th className="py-2 pr-4 font-semibold">Rule</th>
                      <th className="py-2 pr-4 text-right font-semibold">Auto-decided</th>
                      <th className="py-2 pr-4 text-right font-semibold">Review</th>
                      <th className="py-2 pr-4 text-right font-semibold">
                        {data.referenceSource === 'held_out' ? 'Held-out agreement' : 'Same-sample agreement'}
                      </th>
                      <th className="py-2 pr-4 text-right font-semibold">Consistent share</th>
                      <th className="py-2 text-right font-semibold">Test</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.grid.map((row) => {
                      const key = `${row.config.sampleSize}:${row.config.minAgree}`;
                      const current =
                        row.config.sampleSize === selected.config.sampleSize &&
                        row.config.minAgree === selected.config.minAgree;
                      return (
                        <tr
                          key={key}
                          className={`border-b border-[var(--border)] ${
                            current ? 'bg-[var(--surface-2)] font-semibold' : ''
                          }`}
                        >
                          <td className="py-2 pr-4 whitespace-nowrap">
                            {row.config.minAgree} of {row.config.sampleSize} runs/order
                            {current ? <span className="badge badge-accent ml-2">current</span> : null}
                          </td>
                          <td className="tabular py-2 pr-4 text-right">{pct(row.metrics.coverage)}</td>
                          <td className="tabular py-2 pr-4 text-right">{pct(row.metrics.reviewShare)}</td>
                          <td className="tabular py-2 pr-4 text-right">
                            {row.metrics.autoAccuracy === null ? '—' : pct(row.metrics.autoAccuracy)}
                          </td>
                          <td className="tabular py-2 pr-4 text-right">{pct(row.metrics.consistentShare)}</td>
                          <td className="py-2 text-right">
                            {current ? (
                              <span className="text-[12px] muted">Active</span>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => applyConfig(row.config.sampleSize, row.config.minAgree)}
                              >
                                Apply
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mt-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="max-w-[62ch]">
                  <h3 className="display text-[1.35rem] leading-tight">Per-candidate routing</h3>
                  <p className="mt-1 text-[13px] muted">
                    {data.referenceSource === 'held_out'
                      ? 'Consensus is the modal decision across the disjoint replication runs (held-out reference); the guardrail only sees the first '
                      : 'Consensus is the modal decision across the same stored runs (optimistic, not held out); the guardrail only sees the first '}
                    {selected.config.sampleSize} discovery runs per order.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-expanded={showRouting}
                  onClick={() => setShowRouting((value) => !value)}
                >
                  {showRouting ? 'Hide candidates' : `Show ${selected.candidates.length} candidates`}
                </button>
              </div>
              {showRouting ? (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {selected.candidates.map((candidate) => (
                    <li key={candidate.candidateId} className="flex flex-col gap-1.5 py-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="mono w-9 flex-none text-[12px] muted">{candidate.candidateId}</span>
                        <span className="min-w-[140px] flex-1 break-words text-[14px] font-semibold">
                          {candidate.name ?? candidate.label}
                        </span>
                        <span className={`badge ${candidate.outcome === 'auto' ? 'badge-teal' : 'badge-warn'}`}>
                          {candidate.outcome === 'auto' ? 'auto' : 'review'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] muted sm:pl-[48px]">
                        <span>
                          Order A:{' '}
                          {candidate.sampleA.modalDecision
                            ? formatDecision(candidate.sampleA.modalDecision)
                            : '—'}{' '}
                          ({candidate.sampleA.n} runs)
                        </span>
                        <span>
                          Order B:{' '}
                          {candidate.sampleB.modalDecision
                            ? formatDecision(candidate.sampleB.modalDecision)
                            : '—'}{' '}
                          ({candidate.sampleB.n} runs)
                        </span>
                        <span>
                          Consensus:{' '}
                          {candidate.consensusDecision ? formatDecision(candidate.consensusDecision) : '—'} (
                          {pct(candidate.consensusShare, 0)} of runs)
                        </span>
                      </div>
                      {candidate.outcome === 'review' ? (
                        <div className="flex flex-wrap gap-1.5 sm:pl-[48px]">
                          {candidate.reasons.map((reason) => (
                            <span key={reason} className="badge badge-wrap">
                              {REASON_SHORT[reason]}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[12px] muted sm:pl-[48px]">
                          Auto-approved as {candidate.decision ? formatDecision(candidate.decision) : '—'} ·{' '}
                          {candidate.matchesConsensus ? 'matches consensus' : 'differs from consensus'}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
