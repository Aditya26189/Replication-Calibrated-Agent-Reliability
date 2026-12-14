import { NextResponse } from 'next/server';
import { candidateName, getDb, getStudyCandidates, getStudyRecord, parseJson } from '@/lib/db';
import { loadHeldOutReference } from '@/lib/assessment-service';
import { evaluateGuardrail } from '@/lib/guardrail';
import { firstIssue, guardrailQuerySchema } from '@/lib/validation';
import type { DetailRun, GuardrailApiResponse } from '@/lib/types';

export const runtime = 'nodejs';

interface GuardrailObsRow {
  candidate_id: string;
  order_key: string;
  run_index: number;
  decision: string;
  decision_raw: string | null;
  steps_json: string;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = getStudyRecord(id);
  if (!row) return NextResponse.json({ error: 'Study not found' }, { status: 404 });

  const url = new URL(request.url);
  const rawQuery = Object.fromEntries(url.searchParams.entries());
  for (const key of Object.keys(rawQuery)) {
    if (rawQuery[key] === '') delete rawQuery[key];
  }
  const parsed = guardrailQuerySchema.safeParse(rawQuery);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });

  const runsPerOrder = row.runs_per_order;
  const sampleSize = parsed.data.n ?? Math.min(3, runsPerOrder);
  const minAgree = parsed.data.k ?? sampleSize;
  if (sampleSize > runsPerOrder) {
    return NextResponse.json({ error: `n cannot exceed runsPerOrder (${runsPerOrder})` }, { status: 400 });
  }
  if (minAgree > sampleSize) {
    return NextResponse.json({ error: 'k cannot exceed n' }, { status: 400 });
  }
  const gateRaw = parsed.data.gate?.toLowerCase();
  const evidenceGate = !(gateRaw === '0' || gateRaw === 'false' || gateRaw === 'off');

  const candidates = getStudyCandidates(id);
  const runsByCandidate: Record<string, { A: DetailRun[]; B: DetailRun[] }> = {};
  for (const c of candidates) runsByCandidate[c.candidateId] = { A: [], B: [] };

  const obs = getDb()
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, decision_raw, steps_json
       FROM observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, run_index ASC`,
    )
    .all(id) as unknown as GuardrailObsRow[];

  for (const o of obs) {
    const bucket = runsByCandidate[o.candidate_id];
    if (!bucket) continue;
    const entry: DetailRun = {
      runIndex: o.run_index,
      decision: o.decision,
      decisionRaw: o.decision_raw ?? o.decision,
      steps: parseJson<unknown[]>(o.steps_json, []),
    };
    if (o.order_key === 'B') bucket.B.push(entry);
    else bucket.A.push(entry);
  }

  const evaluation = evaluateGuardrail(
    {
      candidates: candidates.map((c) => ({
        candidateId: c.candidateId,
        label: c.label,
        name: candidateName(c.fields),
        fields: c.fields,
      })),
      runsByCandidate,
      referenceRunsByCandidate: loadHeldOutReference(id),
      runsPerOrder,
    },
    { sampleSize, minAgree, evidenceGate },
  );

  const response: GuardrailApiResponse = {
    studyId: id,
    runsPerOrder,
    ...evaluation,
  };
  return NextResponse.json(response);
}
