import { NextResponse } from 'next/server';
import { calibrationRaw } from '@/lib/calibration';

export const runtime = 'nodejs';

/**
 * Local calibration fixture endpoint. It mirrors the shape the app expects from
 * a target ({"runs":[{"decision","steps"}]}) and is used only to verify the pipeline.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  try {
    const response = calibrationRaw(raw);
    return new NextResponse(response, { status: 200, headers: { 'content-type': 'application/json' } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}

export async function GET() {
  return NextResponse.json({
    name: 'Calibration fixture (synthetic test signal)',
    note: 'Not the HyperQuark toy agent. POST {"candidate": {...}, "runs": 1-50}.',
  });
}
