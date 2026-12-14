import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getStudyRecord, getTarget } from '@/lib/db';
import { buildStudyReport } from '@/lib/study-service';
import { StudyReport } from '@/components/study-report';
import { StudyProgress } from '@/components/study-progress';
import { formatDateTime, shortId } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function StudyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getStudyRecord(id);
  if (!row) notFound();
  const liveConnected = getTarget('live') !== null;

  if (row.status === 'running') {
    return (
      <>
        <div className="wrap pt-6">
          <Link href="/" className="link text-[13px]">
            ← Back to overview
          </Link>
        </div>
        <div className="wrap">
          <div className="page-head">
            <div className="eyebrow">
              Study {shortId(id)} · {formatDateTime(row.created_at)} · {row.target_name}
            </div>
            <h1 className="display page-title">How consistent is this shortlisting agent?</h1>
            <p className="deck">
              This study is still running. Progress comes from batch results already stored in SQLite; the report
              appears as soon as the last call lands.
            </p>
          </div>
          <StudyProgress
            studyId={id}
            mode="refresh"
            initial={{
              targetName: row.target_name,
              targetKind: row.target_kind,
              runsPerOrder: row.runs_per_order,
              totalBatches: row.total_batches,
              finishedBatches: row.finished_batches,
              failedBatches: row.failed_batches,
              error: row.error,
            }}
          />
        </div>
      </>
    );
  }

  const report = buildStudyReport(id);
  if (!report) notFound();

  return (
    <>
      <div className="wrap pt-6">
        <Link href="/" className="link text-[13px]">
          ← Back to overview
        </Link>
      </div>
      <StudyReport report={report} studyId={id} liveConnected={liveConnected} />
    </>
  );
}
