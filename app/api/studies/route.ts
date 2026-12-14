import { NextResponse } from 'next/server';
import { listStudyRecords } from '@/lib/db';
import { summaryMeta } from '@/lib/study-service';
import { createAndStartStudy, StudyStartError } from '@/lib/start-study';
import { studyCreateSchema, firstIssue } from '@/lib/validation';

export const runtime = 'nodejs';

export async function GET() {
  const studies = listStudyRecords(30).map((row) => ({
    ...summaryMeta(row),
    candidatesCount: null,
    totalRuns: null,
  }));
  return NextResponse.json({ studies });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON' }, { status: 400 });
  }
  const parsed = studyCreateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    const { id } = createAndStartStudy(parsed.data);
    return NextResponse.json({ id, status: 'running' }, { status: 201 });
  } catch (err) {
    if (err instanceof StudyStartError) return NextResponse.json({ error: err.message }, { status: 400 });
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not start study' }, { status: 500 });
  }
}
