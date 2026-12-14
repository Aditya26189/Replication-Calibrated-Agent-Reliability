import { NextResponse } from 'next/server';
import { candidateName, getDb, getStudyCandidates, getStudyRecord, parseJson } from '@/lib/db';
import { evaluateGuardrail } from '@/lib/guardrail';
import { buildStudyReport } from '@/lib/study-service';
import { buildReleaseBundle, runsToCsv, type ReleaseObservation } from '@/lib/release';
import type { DetailRun } from '@/lib/types';

export const runtime = 'nodejs';

interface ReleaseObsRow {
  candidate_id: string;
  order_key: string;
  run_index: number;
  decision: string;
  decision_raw: string | null;
  steps_json: string;
}

function fileResponse(body: string, type: string, filename: string) {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': type,
      'content-disposition': `attachment; filename="${filename}"`,
    },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getStudyRecord(id);
  if (!row) return NextResponse.json({ error: 'Study not found' }, { status: 404 });

  const report = buildStudyReport(id);
  if (!report || report.summary.totalRuns === 0) {
    return NextResponse.json({ error: 'This study has no stored runs to release yet' }, { status: 409 });
  }

  const candidates = getStudyCandidates(id);
  const runsByCandidate: Record<string, { A: DetailRun[]; B: DetailRun[] }> = {};
  for (const c of candidates) runsByCandidate[c.candidateId] = { A: [], B: [] };
  const observations: ReleaseObservation[] = [];

  const obs = getDb()
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, decision_raw, steps_json
       FROM observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, run_index ASC`,
    )
    .all(id) as unknown as ReleaseObsRow[];
  for (const o of obs) {
    const bucket = runsByCandidate[o.candidate_id];
    const entry: DetailRun = {
      runIndex: o.run_index,
      decision: o.decision,
      decisionRaw: o.decision_raw ?? o.decision,
      steps: parseJson<unknown[]>(o.steps_json, []),
    };
    observations.push({
      candidateId: o.candidate_id,
      orderKey: o.order_key === 'B' ? 'B' : 'A',
      runIndex: o.run_index,
      decision: o.decision,
      decisionRaw: entry.decisionRaw,
      steps: entry.steps,
    });
    if (!bucket) continue;
    if (o.order_key === 'B') bucket.B.push(entry);
    else bucket.A.push(entry);
  }

  const runsPerOrder = report.summary.runsPerOrder;
  const defaultN = Math.min(3, runsPerOrder);
  const guardrail = evaluateGuardrail(
    {
      candidates: candidates.map((c) => ({
        candidateId: c.candidateId,
        label: c.label,
        name: candidateName(c.fields),
        fields: c.fields,
      })),
      runsByCandidate,
      runsPerOrder,
    },
    { sampleSize: defaultN, minAgree: defaultN, evidenceGate: true },
  );

  const generatedAt = new Date().toISOString();
  const bundle = buildReleaseBundle({
    generatedAt,
    summary: report.summary,
    candidates: candidates.map((c) => ({
      candidateId: c.candidateId,
      label: c.label,
      fields: c.fields,
      source: (c as { source?: string | null }).source ?? null,
    })),
    observations,
    guardrailBefore: guardrail.before,
    guardrailSelected: guardrail.selected,
  });

  const safeName = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  const part = (new URL(request.url).searchParams.get('part') ?? 'bundle').toLowerCase();

  if (part === 'memo') return fileResponse(bundle.memo, 'text/markdown; charset=utf-8', `findings-memo-${safeName}.md`);
  if (part === 'csv') return fileResponse(runsToCsv(id, observations), 'text/csv; charset=utf-8', `runs-${safeName}.csv`);
  if (part === 'manifest') return NextResponse.json(bundle.manifest);
  if (part === 'snapshot') {
    return new Response(JSON.stringify(bundle.snapshot, null, 2), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="study-snapshot-${safeName}.json"`,
      },
    });
  }

  return NextResponse.json(bundle);
}
