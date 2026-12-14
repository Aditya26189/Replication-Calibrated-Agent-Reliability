import Link from 'next/link';
import { getTarget, listStudyRecords } from '@/lib/db';
import { loadAssessment } from '@/lib/assessment-service';
import { AssessmentAnswers } from '@/components/assessment-answers';
import { buildStudyReport } from '@/lib/study-service';
import { StudyReport } from '@/components/study-report';
import { StudyProgress } from '@/components/study-progress';
import { formatDateTime, hostOf, shortId } from '@/lib/format';
import type { StudyStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<StudyStatus, string> = {
  running: 'Running',
  complete: 'Complete',
  partial: 'Partial',
  failed: 'Failed',
};

export default async function OverviewPage() {
  const live = getTarget('live');
  const studies = listStudyRecords(8);
  const latest = studies[0] ?? null;
  const report = latest && latest.status !== 'running' ? buildStudyReport(latest.id) : null;
  const latestLive = studies.find((study) => study.target_kind === 'live' && study.status !== 'running') ?? null;
  const overviewAssessment =
    latestLive && latestLive.id !== latest?.id && latestLive.status !== 'running'
      ? loadAssessment(latestLive.id)
      : null;

  if (!latest) {
    return (
      <div className="wrap">
        <div className="page-head">
          <div className="eyebrow">HQ-W27 · Track 04 · Reliable Recruiting Agents</div>
          <h1 className="display page-title">How consistent is this shortlisting agent?</h1>
          <p className="deck">
            A non-deterministic shortlisting agent can look reliable in one lucky demo. This lab runs it on every
            candidate, in both accepted field orders, fifty times per call, and stores each decision and its steps — so
            consistency becomes a number with a confidence interval instead of an impression.
          </p>
        </div>
        <div className="card card-pad">
          <div className="eyebrow">No study stored yet</div>
          <h2 className="display mt-2 text-[1.6rem] leading-tight">Two ways to begin</h2>
          <p className="lead mt-2 text-[15px]">
            {live
              ? 'A live target is saved. Start a study to send every candidate in both field orders and fill the specimen sheet.'
              : 'Connect the private toy-agent address from your task page, or run the clearly labelled calibration fixture first to check the whole instrument end to end.'}
          </p>
          <div className="btn-row mt-5">
            <Link href="/run" className="btn btn-primary">
              Start a study
            </Link>
            <Link href="/connect" className="btn btn-secondary">
              Connect a target
            </Link>
            <Link href="/roster" className="btn btn-ghost">
              View the roster
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (latest.status === 'running') {
    return (
      <div className="wrap">
        <div className="pt-6">
          {live ? (
            <div className="notice notice-info">
              <strong>Live target saved:</strong> {live.name} · {hostOf(live.url)}{' '}
              <Link className="link" href="/connect">
                Edit target
              </Link>
            </div>
          ) : null}
        </div>
        <div className="page-head">
          <div className="eyebrow">
            Latest study · {shortId(latest.id)} · {formatDateTime(latest.created_at)}
          </div>
          <h1 className="display page-title">How consistent is this shortlisting agent?</h1>
          <p className="deck">
            This study is still running. Progress comes from batch results already stored in SQLite; the full specimen
            sheet appears the moment the last call lands.
          </p>
        </div>
        <StudyProgress
          studyId={latest.id}
          mode="refresh"
          initial={{
            targetName: latest.target_name,
            targetKind: latest.target_kind,
            runsPerOrder: latest.runs_per_order,
            totalBatches: latest.total_batches,
            finishedBatches: latest.finished_batches,
            failedBatches: latest.failed_batches,
            error: latest.error,
          }}
        />
      </div>
    );
  }

  return (
    <>
      <div className="wrap pt-6">
        {live ? (
          <div className="notice notice-info">
            <strong>Live target saved:</strong> {live.name} · {hostOf(live.url)}{' '}
            <Link className="link" href="/connect">
              Edit target
            </Link>
          </div>
        ) : (
          <div className="notice notice-warn">
            <strong>No live agent connected yet.</strong> The study below is a calibration fixture, not the HyperQuark
            toy agent. <Link className="link" href="/connect">Connect the toy agent</Link> to measure the real one.
          </div>
        )}
      </div>

      {overviewAssessment && latestLive ? (
        <div className="wrap pt-6">
          <div className="card card-pad">
            <div className="eyebrow">
              Assessment answers · latest live study {shortId(latestLive.id)} · {formatDateTime(latestLive.created_at)}
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="display text-[1.35rem] leading-tight">Corrected reliability assessment answers</h2>
              <Link className="link text-[13px]" href={`/studies/${latestLive.id}`}>
                Open full study
              </Link>
            </div>
            <p className="mt-1 max-w-[68ch] text-[13px] muted">
              Order-A-only instability, the exact integer threshold rule, signed B − A order effect and runs per
              candidate for the live target.
            </p>
            <div className="mt-4">
              <AssessmentAnswers answers={overviewAssessment.answers} />
            </div>
          </div>
        </div>
      ) : null}

      {report ? <StudyReport report={report} studyId={report.summary.id} liveConnected={live !== null} /> : null}

      {studies.length > 1 ? (
        <div className="wrap">
          <section className="section-gap" aria-label="Study history">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
              <h2 className="section-title">Study history</h2>
              <span className="eyebrow">{studies.length} most recent</span>
            </div>
            <ul>
              {studies.slice(1).map((study) => (
                <li key={study.id} className="border-b border-line">
                  <Link
                    href={`/studies/${study.id}`}
                    className="flex min-h-[48px] flex-wrap items-center gap-x-5 gap-y-1 py-3 text-[14px] no-underline transition-colors hover:bg-[var(--surface-2)]"
                  >
                    <span className="mono text-[12px] muted">{shortId(study.id)}</span>
                    <span className="min-w-[160px] flex-1 font-semibold">{study.target_name}</span>
                    <span className={`badge ${study.target_kind === 'live' ? 'badge-teal' : 'badge-warn'}`}>
                      {study.target_kind === 'live' ? 'Live' : 'Calibration'}
                    </span>
                    <span className="text-[13px] muted">{STATUS_LABEL[study.status]}</span>
                    <span className="mono text-[12px] muted">{formatDateTime(study.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
    </>
  );
}
