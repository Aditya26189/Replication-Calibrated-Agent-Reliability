import { NextResponse } from 'next/server';
import { getCandidateDetail } from '@/lib/study-service';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; cid: string }> },
) {
  const { id, cid } = await params;
  const detail = getCandidateDetail(id, decodeURIComponent(cid));
  if (!detail) return NextResponse.json({ error: 'Candidate not found in this study' }, { status: 404 });
  return NextResponse.json({ detail });
}
