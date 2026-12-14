import { NextResponse } from 'next/server';
import { listCandidates, replaceRoster } from '@/lib/db';
import { buildCalibrationRoster } from '@/lib/calibration-roster';
import { normalizeRoster, RosterError } from '@/lib/roster';
import { rosterImportSchema, firstIssue } from '@/lib/validation';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON' }, { status: 400 });
  }
  const parsed = rosterImportSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });

  try {
    if (parsed.data.restoreCalibration) {
      const roster = buildCalibrationRoster();
      const count = replaceRoster(roster, 'calibration');
      return NextResponse.json({ count, source: 'calibration', fieldNames: Object.keys(roster[0].fields) });
    }
    const normalized = normalizeRoster(parsed.data.candidates);
    const count = replaceRoster(normalized, 'imported');
    return NextResponse.json({ count, source: 'imported', fieldNames: Object.keys(normalized[0].fields) });
  } catch (err) {
    if (err instanceof RosterError) return NextResponse.json({ error: err.message }, { status: 400 });
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Import failed' }, { status: 500 });
  }
}

export async function GET() {
  const candidates = listCandidates();
  return NextResponse.json({ count: candidates.length, source: candidates[0]?.source ?? null });
}
