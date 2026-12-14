'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatCount, pct } from '@/lib/format';

export interface StudyProgressData {
  id: string;
  status: 'running' | 'complete' | 'partial' | 'failed';
  targetName: string;
  targetKind: string;
  runsPerOrder: number;
  totalBatches: number;
  finishedBatches: number;
  failedBatches: number;
  error: string | null;
}

interface StudyProgressProps {
  studyId: string;
  initial?: Partial<StudyProgressData>;
  mode?: 'redirect' | 'refresh';
}

export function StudyProgress({ studyId, initial, mode = 'redirect' }: StudyProgressProps) {
  const router = useRouter();
  const [data, setData] = useState<StudyProgressData>({
    id: studyId,
    status: 'running',
    targetName: initial?.targetName ?? 'Target',
    targetKind: initial?.targetKind ?? 'calibration',
    runsPerOrder: initial?.runsPerOrder ?? 50,
    totalBatches: initial?.totalBatches ?? 0,
    finishedBatches: initial?.finishedBatches ?? 0,
    failedBatches: initial?.failedBatches ?? 0,
    error: initial?.error ?? null,
  });
  const [pollError, setPollError] = useState<string | null>(null);

  useEffect(() => {
    if (data.status !== 'running') return;
    let alive = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const res = await fetch(`/api/studies/${encodeURIComponent(studyId)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        const next = (await res.json()) as StudyProgressData;
        if (!alive) return;
        setData({
          id: studyId,
          status: next.status,
          targetName: next.targetName,
          targetKind: next.targetKind,
          runsPerOrder: next.runsPerOrder,
          totalBatches: next.totalBatches,
          finishedBatches: next.finishedBatches,
          failedBatches: next.failedBatches,
          error: next.error,
        });
        setPollError(null);
        if (next.status !== 'running') {
          if (mode === 'redirect') router.push(`/studies/${studyId}`);
          else router.refresh();
          return;
        }
      } catch (err) {
        if (alive) setPollError(err instanceof Error ? err.message : 'Connection problem');
      }
      if (alive) timer = window.setTimeout(poll, 650);
    };
    timer = window.setTimeout(poll, 400);
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [data.status, mode, router, studyId]);

  const total = Math.max(1, data.totalBatches);
  const processed = data.finishedBatches + data.failedBatches;
  const ratio = Math.min(1, processed / total);
  const finished = data.status !== 'running';
  const storedRuns = data.finishedBatches * data.runsPerOrder;

  return (
    <div className="card card-pad" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="eyebrow">{finished ? 'Study finished' : 'Study in progress'}</div>
          <h2 className="display mt-1.5 text-[1.7rem] leading-tight">{data.targetName}</h2>
          <p className="mt-1 text-[13px] muted">
            {data.runsPerOrder} runs requested per call · Order A and Order B for each candidate
          </p>
        </div>
        <div className="mono text-right text-[12px] muted">
          <div className="tabular text-[15px] font-semibold text-ink">{pct(ratio, 0)}</div>
          <div>
            {processed}/{data.totalBatches} calls
          </div>
        </div>
      </div>

      <div
        className="progress-track mt-5"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={data.totalBatches}
        aria-valuenow={processed}
        aria-label="Study calls completed"
      >
        <div className="progress-fill" style={{ width: `${ratio * 100}%` }} />
      </div>

      <div className="mt-5 grid max-w-xl grid-cols-3 gap-4">
        <div>
          <div className="display tabular text-[1.9rem] leading-none">{formatCount(data.finishedBatches)}</div>
          <div className="eyebrow mt-1.5">Calls ok</div>
        </div>
        <div>
          <div className="display tabular text-[1.9rem] leading-none">{formatCount(data.failedBatches)}</div>
          <div className="eyebrow mt-1.5">Calls failed</div>
        </div>
        <div>
          <div className="display tabular text-[1.9rem] leading-none">{formatCount(storedRuns)}</div>
          <div className="eyebrow mt-1.5">Runs stored</div>
        </div>
      </div>

      <p className="mt-4 max-w-[66ch] text-[13px] leading-relaxed muted">
        Each call asks the target for {data.runsPerOrder} runs and stores every decision and step as soon as it lands.
        Batches live in SQLite, so a stopped runner resumes pending calls from where it left off.
      </p>

      {pollError ? (
        <div className="notice notice-err mt-4">
          <strong>Connection problem while polling.</strong> {pollError}. Retrying…
        </div>
      ) : null}

      {finished ? (
        <div className="notice notice-ok mt-4">
          <strong>
            {data.status === 'complete'
              ? 'All calls succeeded.'
              : data.status === 'partial'
                ? 'Finished with failed calls.'
                : 'Study failed.'}
          </strong>{' '}
          {mode === 'redirect' ? 'Opening the report…' : 'Refreshing the report…'}{' '}
          <Link className="link" href={`/studies/${studyId}`}>
            Open report now
          </Link>
        </div>
      ) : null}
    </div>
  );
}
