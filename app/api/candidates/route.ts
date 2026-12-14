import { NextResponse } from 'next/server';
import { listCandidates } from '@/lib/db';

export const runtime = 'nodejs';

export async function GET() {
  const candidates = listCandidates();
  return NextResponse.json({
    count: candidates.length,
    source: candidates[0]?.source ?? null,
    fieldNames: candidates[0] ? Object.keys(candidates[0].fields) : [],
    candidates,
  });
}
