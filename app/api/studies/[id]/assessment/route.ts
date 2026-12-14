import { NextResponse } from 'next/server';
import { loadAssessment } from '@/lib/assessment-service';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const data = loadAssessment(id);
  if (!data) return NextResponse.json({ error: 'Study not found' }, { status: 404 });
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
