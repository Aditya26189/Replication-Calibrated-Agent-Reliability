'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { TargetRecord } from '@/lib/types';
import { formatCount, formatDateTime, hostOf } from '@/lib/format';
import { StudyProgress } from '@/components/study-progress';

interface RunFormProps {
  targets: TargetRecord[];
  rosterCount: number;
  rosterSource: string | null;
  initialTarget?: string;
}

const QUICK_RUNS = [50, 25, 10];

export function RunForm({ targets, rosterCount, rosterSource, initialTarget }: RunFormProps) {
  const live = targets.find((t) => t.kind === 'live') ?? null;
  const calibration = targets.find((t) => t.kind === 'calibration') ?? null;
  const liveAvailable = Boolean(live && live.url);
  const calibrationAvailable = Boolean(calibration);

  const [targetKind, setTargetKind] = useState<'live' | 'calibration'>(
    initialTarget === 'calibration' ? 'calibration' : liveAvailable ? 'live' : 'calibration',
  );
  const [runsInput, setRunsInput] = useState('50');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeStudyId, setActiveStudyId] = useState<string | null>(null);

  const parsedRuns = Number.parseInt(runsInput, 10);
  const runsValid = Number.isFinite(parsedRuns) && parsedRuns >= 1 && parsedRuns <= 50;
  const runs = runsValid ? parsedRuns : 50;
  const calls = rosterCount * 2;
  const totalRuns = calls * runs;
  const selectedAvailable = targetKind === 'live' ? liveAvailable : calibrationAvailable;

  const start = async () => {
    setError(null);
    if (!runsValid) {
      setError('Runs per call must be a whole number between 1 and 50.');
      return;
    }
    if (rosterCount === 0) {
      setError('The roster is empty. Import candidates first.');
      return;
    }
    if (!selectedAvailable) {
      setError('That target is not available.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/studies', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ targetKind, runsPerOrder: runs }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Could not start study (${res.status})`);
      setActiveStudyId(data.id as string);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start study');
    } finally {
      setSubmitting(false);
    }
  };

  if (activeStudyId) {
    return (
      <div>
        <StudyProgress
          studyId={activeStudyId}
          mode="redirect"
          initial={{
            targetName: targetKind === 'live' ? live?.name ?? 'Live target' : calibration?.name ?? 'Calibration fixture',
            targetKind,
            runsPerOrder: runs,
            totalBatches: calls,
            finishedBatches: 0,
            failedBatches: 0,
            error: null,
          }}
        />
        <p className="mt-4 text-[13px] muted">
          Calls start immediately and write to SQLite as they finish. If this page is closed, reopening the study resumes
          any pending calls from the stored batches.
        </p>
      </div>
    );
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <div className="card card-pad">
        <div className="eyebrow">Step 1</div>
        <h2 className="display mt-1.5 text-[1.6rem] leading-tight">Choose the target</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Study target">
          <button
            type="button"
            role="radio"
            aria-checked={targetKind === 'live'}
            className={`target-option ${targetKind === 'live' ? 'selected' : ''} ${liveAvailable ? '' : 'disabled'}`}
            disabled={!liveAvailable}
            onClick={() => setTargetKind('live')}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">Live toy agent</span>
              <span className={`badge ${liveAvailable ? 'badge-teal' : ''}`}>{liveAvailable ? 'Connected' : 'Not connected'}</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed muted">
              {live
                ? `${live.name} · ${hostOf(live.url)} · saved ${formatDateTime(live.updatedAt)}`
                : 'No private address saved yet. Paste it under Connect, test it on one candidate, then run the full study here.'}
            </p>
            {liveAvailable && live ? (
              <p className="mono mt-2 break-words text-[11px] muted">
                {live.method} · {live.requestTemplate.replace(/\s+/g, ' ').slice(0, 80)}
                {live.requestTemplate.length > 80 ? '…' : ''}
              </p>
            ) : null}
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={targetKind === 'calibration'}
            className={`target-option ${targetKind === 'calibration' ? 'selected' : ''} ${calibrationAvailable ? '' : 'disabled'}`}
            disabled={!calibrationAvailable}
            onClick={() => setTargetKind('calibration')}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">Calibration fixture</span>
              <span className="badge badge-warn">Synthetic</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed muted">
              Local known-answer test signal. It verifies batching, storage and metrics end to end — it is not the
              HyperQuark toy agent, and its results are labelled as calibration everywhere.
            </p>
          </button>
        </div>
        {!liveAvailable ? (
          <p className="notice notice-info mt-3">
            <span>
              Have the address? <Link className="link" href="/connect">Connect the live toy agent</Link> first, then come
              back here.
            </span>
          </p>
        ) : null}
        {targetKind === 'calibration' && rosterSource !== 'calibration' ? (
          <p className="notice notice-warn mt-3">
            <strong>Roster mismatch.</strong> The current roster was imported and differs from the seeded calibration
            roster. The fixture is tuned to the seeded candidates, so imported profiles will mostly score as rejects.
          </p>
        ) : null}
        {rosterCount === 0 ? (
          <p className="notice notice-err mt-3">
            <strong>Roster is empty.</strong> <Link className="link" href="/roster">Import candidates</Link> before
            starting a study.
          </p>
        ) : null}
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Step 2</div>
        <h2 className="display mt-1.5 text-[1.6rem] leading-tight">Set the repetitions</h2>
        <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,280px)_1fr] md:items-start">
          <div>
            <label className="field-label" htmlFor="runs-per-order">
              Runs per call (1–50)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="runs-per-order"
                className="input tabular"
                type="number"
                min={1}
                max={50}
                step={1}
                value={runsInput}
                onChange={(e) => setRunsInput(e.target.value)}
                onBlur={() => {
                  if (runsValid) setRunsInput(String(runs));
                }}
                aria-invalid={!runsValid}
                aria-describedby="runs-help"
                style={{ maxWidth: 120, minHeight: 44 }}
              />
              <div className="flex gap-2">
                {QUICK_RUNS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className="chip-btn"
                    aria-pressed={runsInput === String(n)}
                    style={runsInput === String(n) ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                    onClick={() => setRunsInput(String(n))}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <p id="runs-help" className="field-help">
              Each call asks the target for <code className="mono">runs=N</code>. If a call does not return exactly N
              runs, it is recorded as failed rather than silently under-counted.
            </p>
            {!runsValid ? (
              <p className="mt-2 text-[13px] font-medium text-[color:var(--err-ink)]" role="alert">
                Enter a whole number from 1 to 50.
              </p>
            ) : null}
          </div>

          <div className="rounded-[var(--corner-sm)] border border-line bg-[var(--surface-2)] p-4 sm:p-5">
            <div className="eyebrow">Experiment size</div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div>
                <div className="display tabular text-[1.9rem] leading-none">{formatCount(rosterCount)}</div>
                <div className="eyebrow mt-1.5">Candidates</div>
              </div>
              <div>
                <div className="display tabular text-[1.9rem] leading-none">{formatCount(calls)}</div>
                <div className="eyebrow mt-1.5">Calls</div>
              </div>
              <div>
                <div className="display tabular text-[1.9rem] leading-none">{formatCount(totalRuns)}</div>
                <div className="eyebrow mt-1.5">Runs stored</div>
              </div>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed muted">
              {formatCount(rosterCount)} candidates × 2 field orders × {runs} runs = {formatCount(totalRuns)} stored
              decisions in {formatCount(calls)} calls. Order A sends fields in the stored sequence; Order B reverses
              the key sequence of the identical values.
            </p>
          </div>
        </div>

        {error ? (
          <div className="notice notice-err mt-5" role="alert">
            <strong>Study not started.</strong> {error}
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-5">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || rosterCount === 0 || !selectedAvailable || !runsValid}
          >
            {submitting ? 'Starting…' : `Start study · ${formatCount(totalRuns)} runs`}
          </button>
          <span className="text-[13px] muted">
            {targetKind === 'live' ? 'Calls the saved live target server-side.' : 'Runs the in-process calibration fixture.'}
          </span>
        </div>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">The protocol, in one glance</div>
        <div className="mt-3 grid gap-x-8 gap-y-3 text-[13px] leading-relaxed muted md:grid-cols-2">
          <p>
            <b className="text-ink">Two orders per candidate.</b> The same field values are serialised twice: stored key
            order (A) and reversed key order (B). Nothing else changes.
          </p>
          <p>
            <b className="text-ink">Batched repetitions.</b> One call per candidate × order with{' '}
            <code className="mono">runs=N</code>; every returned run becomes its own observation row with decision and
            steps.
          </p>
          <p>
            <b className="text-ink">Loud failures.</b> Non-2xx responses, unparseable bodies, missing decisions or a run
            count that differs from N fail the call with the stored error message — no silent gaps.
          </p>
          <p>
            <b className="text-ink">Resumable and frozen.</b> Batches are stored individually, failed calls can be
            retried, and each study freezes its own candidate roster and target config for reproducibility.
          </p>
        </div>
      </div>
    </form>
  );
}
