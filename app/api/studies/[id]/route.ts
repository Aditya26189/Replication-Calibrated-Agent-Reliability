import { NextResponse } from 'next/server';
import { getStudyRecord } from '@/lib/db';
import { buildStudyReport } from '@/lib/study-service';
import { isStudyJobActive, kickStudy } from '@/lib/runner';
import type { StudyStatus } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getStudyRecord(id);
  if (!row) return NextResponse.json({ error: 'Study not found' }, { status: 404 });

  if (row.status === 'running' && !isStudyJobActive(id)) {
    kickStudy(id);
  }

  const report = row.status === 'running' ? null : buildStudyReport(id);
  return NextResponse.json({
    id: row.id,
    targetName: row.target_name,
    targetKind: row.target_kind,
    runsPerOrder: row.runs_per_order,
    status: row.status as StudyStatus,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    totalBatches: row.total_batches,
    finishedBatches: row.finished_batches,
    failedBatches: row.failed_batches,
    error: row.error,
    candidatesCount: report?.summary.candidatesCount ?? null,
    totalRuns: report?.summary.totalRuns ?? null,
    report,
  });
}
