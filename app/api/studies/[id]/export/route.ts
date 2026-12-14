import { NextResponse } from 'next/server';
import { buildStudyReport } from '@/lib/study-service';

export const runtime = 'nodejs';

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = buildStudyReport(id);
  if (!report) return NextResponse.json({ error: 'Study not found' }, { status: 404 });
  const format = (new URL(request.url).searchParams.get('format') ?? 'json').toLowerCase();
  const safeName = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);

  if (format === 'csv') {
    const lines = ['study_id,target_name,target_kind,candidate_id,candidate_label,order_key,run_index,decision'];
    for (const c of report.summary.candidates) {
      const runs = report.runsByCandidate[c.candidateId] ?? { A: [], B: [] };
      for (const orderKey of ['A', 'B'] as const) {
        runs[orderKey].forEach((decision, index) => {
          lines.push(
            [
              id,
              report.summary.targetName,
              report.summary.targetKind,
              c.candidateId,
              c.label,
              orderKey,
              String(index),
              decision,
            ]
              .map(csvCell)
              .join(','),
          );
        });
      }
    }
    return new Response(lines.join('\n') + '\n', {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="reliability-study-${safeName}.csv"`,
      },
    });
  }

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      study: report.summary,
      runsByCandidate: report.runsByCandidate,
    };
    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="reliability-study-${safeName}.json"`,
      },
    });
  }

  return NextResponse.json({ error: 'format must be csv or json' }, { status: 400 });
}
