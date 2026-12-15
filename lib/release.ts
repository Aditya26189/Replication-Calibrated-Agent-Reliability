import { createHash } from 'node:crypto';
import { buildFindingsMemo } from './memo';
import type {
  GuardrailBeforeMetrics,
  GuardrailConfigResult,
  StudySummary,
} from './types';

export interface ReleaseObservation {
  candidateId: string;
  orderKey: 'A' | 'B';
  runIndex: number;
  decision: string;
  decisionRaw: string;
  steps: unknown[];
}

export interface ReleaseCandidate {
  candidateId: string;
  label: string;
  fields: Record<string, unknown>;
  source: string | null;
}

export interface RerunStep {
  title: string;
  command: string;
  note?: string;
}

export interface ReleaseManifest {
  studyId: string;
  createdAt: string;
  memoSha256: string;
  snapshotSha256: string;
  runsCsvSha256: string;
  artifacts: Array<{ name: string; sha256: string; bytes: number }>;
  counts: {
    observations: number;
    candidates: number;
    runsPerOrder: number;
    totalRuns: number;
  };
}

export interface ReleaseBundle {
  manifest: ReleaseManifest;
  memo: string;
  snapshot: {
    study: StudySummary;
    candidates: ReleaseCandidate[];
    observations: ReleaseObservation[];
  };
  runsCsv: string;
  rerun: { steps: RerunStep[]; commands: string[] };
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function runsToCsv(studyId: string, observations: ReleaseObservation[]): string {
  const lines = [
    'study_id,candidate_id,order_key,run_index,decision,decision_raw,steps_json',
  ];
  for (const o of observations) {
    lines.push(
      [
        studyId,
        o.candidateId,
        o.orderKey,
        String(o.runIndex),
        o.decision,
        o.decisionRaw,
        JSON.stringify(o.steps),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}

export function rerunRecipe(studyId: string, targetKind: string, runsPerOrder: number): RerunStep[] {
  const steps: RerunStep[] = [
    {
      title: 'Seed roster and targets (resets the database)',
      command: 'npm run seed',
      note: 'Installs the 40-candidate calibration roster and the calibration target.',
    },
    {
      title: 'Start a study with the same protocol',
      command: `curl -s -X POST http://127.0.0.1:3000/api/studies -H 'content-type: application/json' -d '{"targetKind":"${targetKind}","runsPerOrder":${runsPerOrder}}'`,
      note: 'Returns {"id": "..."} — the study id used below.',
    },
    {
      title: 'Drive the resumable runner until the study is complete',
      command: `curl -s -X POST http://127.0.0.1:3000/api/studies/${studyId}/resume`,
      note: 'Safe to repeat: pending and failed batches are re-queued; status via GET /api/studies/' + studyId + '.',
    },
    {
      title: 'Recompute the report and this release from stored observations',
      command: `curl -s -o release.json http://127.0.0.1:3000/api/studies/${studyId}/release`,
      note: 'Compare manifest hashes and metric values with the bundled snapshot.',
    },
  ];
  return steps;
}

export interface BuildBundleInput {
  generatedAt: string;
  summary: StudySummary;
  candidates: ReleaseCandidate[];
  observations: ReleaseObservation[];
  guardrailBefore: GuardrailBeforeMetrics | null;
  guardrailSelected: GuardrailConfigResult | null;
}

export function buildReleaseBundle(input: BuildBundleInput): ReleaseBundle {
  const { summary } = input;
  const memo = buildFindingsMemo({
    summary,
    guardrailBefore: input.guardrailBefore,
    guardrailSelected: input.guardrailSelected,
    generatedAt: input.generatedAt,
  });
  const snapshot = {
    study: summary,
    candidates: input.candidates,
    observations: input.observations,
  };
  const snapshotJson = JSON.stringify(snapshot, null, 2);
  const runsCsv = runsToCsv(summary.id, input.observations);
  const rerun = { steps: rerunRecipe(summary.id, summary.targetKind, summary.runsPerOrder), commands: [] as string[] };
  rerun.commands = rerun.steps.map((step) => step.command);

  const manifest: ReleaseManifest = {
    studyId: summary.id,
    createdAt: input.generatedAt,
    memoSha256: sha256(memo),
    snapshotSha256: sha256(snapshotJson),
    runsCsvSha256: sha256(runsCsv),
    artifacts: [
      { name: 'findings-memo.md', sha256: sha256(memo), bytes: Buffer.byteLength(memo, 'utf8') },
      { name: 'study-snapshot.json', sha256: sha256(snapshotJson), bytes: Buffer.byteLength(snapshotJson, 'utf8') },
      { name: 'runs.csv', sha256: sha256(runsCsv), bytes: Buffer.byteLength(runsCsv, 'utf8') },
    ],
    counts: {
      observations: input.observations.length,
      candidates: input.candidates.length,
      runsPerOrder: summary.runsPerOrder,
      totalRuns: summary.totalRuns,
    },
  };

  return { manifest, memo, snapshot, runsCsv, rerun };
}
