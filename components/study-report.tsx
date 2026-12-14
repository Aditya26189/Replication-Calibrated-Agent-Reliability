'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { StudyReportData } from '@/lib/types';
import { decisionTone, formatDecision } from '@/lib/analysis';
import { formatCount, formatDateTime, pct, shortId } from '@/lib/format';
import { DecisionLegend, DistBar } from '@/components/primitives';
import { SpecimenSheet } from '@/components/specimen-sheet';
import { CandidateDetail } from '@/components/candidate-detail';
import { GuardrailPanel } from '@/components/guardrail-panel';
import { ResearchSections } from '@/components/research-sections';
import { ReleaseCard } from '@/components/release-card';

function RetryFailedButton({ studyId }: { studyId: string }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'retrying' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const retry = async () => {
    setState('retrying');
    setMessage('');
    try {
      const res = await fetch(`/api/studies/${encodeURIComponent(studyId)}/resume`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error ?? `Retry failed (${res.status})`);
      }
      let tries = 0;
      const timer = window.setInterval(async () => {
        tries += 1;
        try {
          const r = await fetch(`/api/studies/${encodeURIComponent(studyId)}`, { cache: 'no-store' });
          const d = (await r.json()) as { status?: string };
          if (d.status === 'running' || d.status === 'complete') {
            window.clearInterval(timer);
            router.refresh();
            return;
          }
        } catch {
          // keep polling until the attempt limit
        }
        if (tries >= 12) {
          window.clearInterval(timer);
          router.refresh();
        }
      }, 700);
    } catch (err) {
      setState('error');
      setMessage(err instanceof Error ? err.message : 'Could not retry');
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary btn-sm" onClick={retry} disabled={state === 'retrying'}>
        {state === 'retrying' ? 'Retrying failed calls…' : 'Retry failed calls'}
      </button>
      {state === 'error' ? <span className="text-[12px]">{message}</span> : null}
    </span>
  );
}

export function StudyReport({
  report,
  studyId,
  liveConnected = false,
}: {
  report: StudyReportData;
  studyId: string;
  liveConnected?: boolean;
}) {
  const { summary } = report;
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const inspectFromList = (candidateId: string) => {
    setSelectedId(candidateId);
    window.requestAnimationFrame(() => {
      const el = document.getElementById('candidate-detail');
      if (!el) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    });
  };

  if (summary.status === 'failed' || summary.totalRuns === 0) {
    return (
      <div className="wrap">
        <div className="page-head">
          <div className="eyebrow">Study {shortId(summary.id)} · {formatDateTime(summary.createdAt)}</div>
          <h1 className="display page-title">How consistent is this shortlisting agent?</h1>
          <p className="deck">
            This study has no stored runs yet. Every one of the {summary.totalBatches} calls failed, so there is nothing
            to compute. The error is shown below.
          </p>
        </div>
        <div className="card card-pad">
          <div className="notice notice-err">
            <strong>Study failed.</strong> {summary.error ?? 'All batch calls failed.'}
          </div>
          <div className="btn-row mt-5">
            <RetryFailedButton studyId={studyId} />
            <Link href="/connect" className="btn btn-primary">
              Check target connection
            </Link>
            <Link href="/run" className="btn btn-secondary">
              Start a new study
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const partial = summary.status === 'partial';
  const deck = `Across ${formatCount(summary.totalRuns)} stored runs — ${summary.candidatesCount} candidates, two field orders, ${
    summary.runsPerOrder
  } runs requested per call — ${pct(summary.meanModalShare)} of runs land on their candidate-order’s most common decision (95% CI ${pct(
    summary.ciLow,
  )}–${pct(summary.ciHigh)}). ${summary.orderSensitiveCount} of ${summary.candidatesCount} candidates change their leading decision when the field order is reversed; ${
    summary.candidateUnanimousCount
  } of ${summary.candidatesCount} give the same decision in every run.${partial ? ' This study is partial: some calls failed, so cells with runs are summarised.' : ''}`;

  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">
          Study {shortId(summary.id)} · {formatDateTime(summary.createdAt)} · {summary.targetName}
        </div>
        <h1 className="display page-title">How consistent is this shortlisting agent?</h1>
        <p className="deck">{deck}</p>
        <div className="btn-row mt-7">
          <Link href="/run" className="btn btn-primary">
            New study
          </Link>
          <a className="btn btn-secondary" href={`/api/studies/${studyId}/export?format=csv`}>
            Export runs (CSV)
          </a>
          <a className="btn btn-secondary" href={`/api/studies/${studyId}/export?format=json`}>
            Summary + runs (JSON)
          </a>
        </div>
      </div>

      <div className="space-y-3">
        {summary.targetKind === 'calibration' ? (
          <div className="notice notice-warn">
            <strong>Calibration fixture.</strong> This study ran against the local synthetic test signal to verify the
            instrument — it is not the HyperQuark toy agent.{' '}
            {liveConnected ? (
              <Link className="link" href="/run">
                Start a new study on the saved live target
              </Link>
            ) : (
              <Link className="link" href="/connect">
                Connect the live agent
              </Link>
            )}{' '}
            to measure the real one.
          </div>
        ) : (
          <div className="notice notice-info">
            <strong>Live target.</strong> Calls were sent server-side to your saved toy-agent address; every decision and
            step returned is stored below.
          </div>
        )}
        {partial ? (
          <div className="notice notice-err">
            <strong>Partial study.</strong> {summary.failedBatches} of {summary.totalBatches} calls failed;{' '}
            {formatCount(summary.totalRuns)} runs from successful calls are stored. <RetryFailedButton studyId={studyId} />
          </div>
        ) : null}
      </div>

      <section className="section-gap" aria-label="Headline results">
        <div className="stat-band">
          <div className="stat">
            <div className="stat-value">{pct(summary.meanModalShare)}</div>
            <div className="stat-label eyebrow">Modal agreement</div>
            <div className="stat-note">
              95% CI {pct(summary.ciLow)}–{pct(summary.ciHigh)} · mean over {summary.totalCells} candidate × order cells
            </div>
          </div>
          <div className="stat">
            <div className="stat-value tabular">
              {summary.unanimousCells}/{summary.totalCells}
            </div>
            <div className="stat-label eyebrow">Unanimous cells</div>
            <div className="stat-note">
              {pct(summary.unanimousCellRate, 0)} of cells returned the same decision in every run
            </div>
          </div>
          <div className="stat">
            <div className="stat-value tabular">
              {summary.orderSensitiveCount}/{summary.candidatesCount}
            </div>
            <div className="stat-label eyebrow">Order-sensitive</div>
            <div className="stat-note">
              {pct(summary.orderSensitiveRate, 0)} flip their leading decision when field order is reversed
            </div>
          </div>
          <div className="stat">
            <div className="stat-value tabular">{(summary.meanInstability * 100).toFixed(1)}</div>
            <div className="stat-label eyebrow">Mean instability</div>
            <div className="stat-note">
              100 minus modal share, averaged over cells; {summary.zeroInstabilityCells} fully stable
            </div>
          </div>
          <div className="stat">
            <div className="stat-value tabular">
              {summary.meanOrderEffect === null ? '—' : `${summary.meanOrderEffect >= 0 ? '+' : ''}${(summary.meanOrderEffect * 100).toFixed(1)}`}
            </div>
            <div className="stat-label eyebrow">Order effect (b−a)</div>
            <div className="stat-note">Mean modal share under reversed order minus original order</div>
          </div>
          <div className="stat">
            <div className="stat-value tabular">{formatCount(summary.totalRuns)}</div>
            <div className="stat-label eyebrow">Stored runs</div>
            <div className="stat-note">
              {formatCount(summary.finishedBatches)} of {summary.totalBatches} calls succeeded · {summary.runsPerOrder}{' '}
              runs per call
            </div>
          </div>
        </div>
      </section>

      <section className="section-gap" aria-labelledby="sheet-title">
        <div className="card card-pad">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-[60ch]">
              <div className="eyebrow">Every run, in call order</div>
              <h2 id="sheet-title" className="display mt-2 text-[1.9rem] leading-tight">
                The specimen sheet
              </h2>
              <p className="lead mt-3 text-[15px]">
                Each row is one candidate: {summary.runsPerOrder} cells for Order A (stored field order), then{' '}
                {summary.runsPerOrder} for Order B (reversed). Colour is the decision. A solid row is stable; static is
                instability. Select a row to inspect its distributions, fields and stored steps.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <span className="eyebrow">Decision key</span>
              <div className="legend">
                {summary.decisions.map((decision) => (
                  <span className="legend-item" key={decision}>
                    <span className={`swatch tone-${decisionTone(decision)}`} aria-hidden="true" />
                    {formatDecision(decision)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            <label htmlFor="candidate-picker" className="text-[13px] font-semibold">
              Inspect candidate
            </label>
            <select
              id="candidate-picker"
              className="select"
              style={{ maxWidth: 340 }}
              value={selectedId ?? ''}
              onChange={(event) => {
                if (event.target.value) setSelectedId(event.target.value);
              }}
            >
              <option value="">Select by name or id…</option>
              {summary.candidates.map((candidate) => (
                <option key={candidate.candidateId} value={candidate.candidateId}>
                  {candidate.label}
                </option>
              ))}
            </select>
            <span className="mono text-[11px] uppercase tracking-[0.06em] muted">
              Hover a row for counts · scroll sideways on small screens
            </span>
          </div>

          <div className="mt-5">
            <SpecimenSheet
              candidates={summary.candidates}
              runsByCandidate={report.runsByCandidate}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line pt-3 text-[12px] muted">
            <span>
              <b className="text-ink">{summary.candidatesCount}</b> rows ×{' '}
              <b className="text-ink">{summary.runsPerOrder * 2}</b> runs each ={' '}
              <b className="text-ink">{formatCount(summary.totalRuns)}</b> stored decisions
            </span>
            <span>Cells follow run order inside each call of runs={summary.runsPerOrder}.</span>
          </div>
        </div>

        {selectedId ? (
          <div className="mt-5">
            <CandidateDetail studyId={studyId} candidateId={selectedId} onClose={() => setSelectedId(null)} />
          </div>
        ) : (
          <p className="mt-3 text-[13px] muted">
            No candidate selected yet — pick a row in the sheet or choose one from the list above.
          </p>
        )}
      </section>

      <ResearchSections studyId={studyId} />

      <GuardrailPanel studyId={studyId} runsPerOrder={summary.runsPerOrder} />

      <section className="section-gap">
        <ReleaseCard studyId={studyId} />
      </section>

      <section className="section-gap grid gap-6 lg:grid-cols-[1.2fr_1fr]" aria-label="Interpretation">
        <div className="card card-pad">
          <div className="eyebrow">Where the answer moves</div>
          <h2 className="display mt-2 text-[1.7rem] leading-tight">Least consistent candidates</h2>
          <div className="mt-3 divide-y divide-[var(--border)]">
            {summary.leastConsistent.map((candidate, index) => (
              <button
                key={candidate.candidateId}
                type="button"
                onClick={() => inspectFromList(candidate.candidateId)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 py-3 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]"
              >
                <span className="mono w-5 flex-none text-[12px] muted">{String(index + 1).padStart(2, '0')}</span>
                <span className="min-w-[150px] flex-1">
                  <span className="block text-[14px] font-semibold">{candidate.label}</span>
                  <span className="mt-1.5 block max-w-[280px]">
                    <DistBar counts={candidate.combined.counts} label={`${candidate.label} pooled distribution`} />
                  </span>
                </span>
                <span className="text-right text-[13px] tabular">
                  <span className="block font-semibold">{pct(candidate.combined.modalShare)} modal share</span>
                  <span className="block muted">
                    TV {candidate.tvDistance === null ? '—' : candidate.tvDistance.toFixed(2)}
                    {candidate.orderSensitive ? ' · flips by order' : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <div className="mt-6 border-t border-line pt-5">
            <h3 className="section-title text-[1.05rem]">Field-order flips</h3>
            <p className="mt-1.5 max-w-[62ch] text-[13px] leading-relaxed muted">
              Candidates whose leading decision changes when the field order is reversed ({summary.orderSensitiveCount}{' '}
              of {summary.candidatesCount}; mean TV distance{' '}
              {summary.meanTvDistance === null ? '—' : summary.meanTvDistance.toFixed(3)}). Select one to inspect.
            </p>
            {summary.orderFlips.length === 0 ? (
              <p className="notice notice-info mt-3">
                No candidate changes its leading decision between Order A and Order B in this study.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {summary.orderFlips.map((candidate) => (
                  <button
                    key={candidate.candidateId}
                    type="button"
                    className="chip-btn"
                    onClick={() => inspectFromList(candidate.candidateId)}
                    title={`${candidate.label}: Order A ${
                      candidate.orderA.modalDecision ? formatDecision(candidate.orderA.modalDecision) : '—'
                    } → Order B ${candidate.orderB.modalDecision ? formatDecision(candidate.orderB.modalDecision) : '—'}`}
                  >
                    {candidate.candidateId} ·{' '}
                    {candidate.orderA.modalDecision ? formatDecision(candidate.orderA.modalDecision) : '—'} →{' '}
                    {candidate.orderB.modalDecision ? formatDecision(candidate.orderB.modalDecision) : '—'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="card card-pad">
            <div className="eyebrow">Decision mix · all runs</div>
            <h2 className="display mt-2 text-[1.7rem] leading-tight">What the agent chose</h2>
            <div className="mt-4">
              <DistBar counts={summary.decisionMix} large />
            </div>
            <div className="mt-3">
              <DecisionLegend counts={summary.decisionMix} />
            </div>
            <p className="mt-4 text-[13px] muted">
              Across {formatCount(summary.totalRuns)} stored runs, ordered by frequency.
            </p>
          </div>

          <div className="card card-pad">
            <div className="eyebrow">Method, briefly</div>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-2.5 text-[13px] leading-relaxed muted">
              <dt className="font-semibold text-ink">Cell</dt>
              <dd>= one candidate × one field order (two per candidate).</dd>
              <dt className="font-semibold text-ink">Modal share</dt>
              <dd>= share of runs on that cell’s most common decision; 100% means every run agreed.</dd>
              <dt className="font-semibold text-ink">Order flip</dt>
              <dd>= leading decision differs between Order A and Order B.</dd>
              <dt className="font-semibold text-ink">TV distance</dt>
              <dd>= total variation between the two decision distributions (0 identical, 1 disjoint).</dd>
              <dt className="font-semibold text-ink">95% CI</dt>
              <dd>= percentile bootstrap over candidates (1,000 resamples), reflecting candidate-to-candidate variation rather than run noise.</dd>
            </dl>
            <p className="mt-3 text-[13px] leading-relaxed muted">
              Every number here is computed from observations stored in SQLite for this study —{' '}
              {formatCount(summary.finishedBatches)} successful calls, {formatCount(summary.totalRuns)} runs. Study id{' '}
              <span className="mono">{summary.id}</span>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
