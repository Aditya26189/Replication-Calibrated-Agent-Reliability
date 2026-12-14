import { NextResponse } from 'next/server';
import { getStudyRecord } from '@/lib/db';
import { isStudyJobActive, kickStudy } from '@/lib/runner';

export const runtime = 'nodejs';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getStudyRecord(id);
  if (!row) return NextResponse.json({ error: 'Study not found' }, { status: 404 });
  if (row.status === 'complete') {
    return NextResponse.json({ id, status: 'complete' });
  }
  if (row.status === 'running') {
    if (!isStudyJobActive(id)) kickStudy(id);
    return NextResponse.json({ id, status: 'running' }, { status: 202 });
  }
  if (!isStudyJobActive(id)) kickStudy(id, { retryFailed: true });
  return NextResponse.json({ id, status: 'running' }, { status: 202 });
}
