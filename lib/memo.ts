import { formatCount, pct } from './format';
import type {
  GuardrailBeforeMetrics,
  GuardrailConfigResult,
  StudySummary,
} from './types';

export interface MemoInput {
  summary: StudySummary;
  guardrailBefore: GuardrailBeforeMetrics | null;
  guardrailSelected: GuardrailConfigResult | null;
  generatedAt: string;
}

const METHOD_NOTE =
  'Every candidate is submitted to the agent twice per run batch: Order A sends the candidate fields in the ' +
  'stored field order, Order B reverses the key order. Each call requests N runs and returns one decision ' +
  '(and its step list) per run; every run is persisted as one observation row before any metric is computed.';

const THRESHOLDS = [
  'Primary consistency metric: mean per-candidate pooled modal share, reported with a 95% cluster-bootstrap CI that resamples candidates (1,000 iterations, fixed seed 20261216) so candidate-level clustering drives the interval.',
  'Order sensitivity: a candidate is order-sensitive when its most common decision under Order A differs from Order B; the count is reported with its share of the roster.',
  'Unanimity: a candidate-order cell is unanimous when every stored run in it returns the same decision; a candidate is unanimous when both cells are.',
  'Guardrail (post-hoc analysis): a candidate is auto-approved only if the two orders agree on their modal decision over the first n runs per order, each order’s modal decision appears at least k of n times, and the evidence gate passes (fields present, steps present, no step claiming a required skill the candidate lacks). The default rule is 3 of 3 runs per order with the gate on.',
  'Reference for guardrail accuracy: the pooled modal decision across all stored runs for that candidate (ties broken by decision name, ascending).',
] as const;

export function buildFindingsMemo(input: MemoInput): string {
  const { summary } = input;
  const fixture = summary.targetKind === 'calibration';
  const lines: string[] = [];

  lines.push(`# Findings memo — agent shortlisting consistency (${summary.id})`);
  lines.push('');
  lines.push(`Generated ${input.generatedAt}.`);
  lines.push('');
  lines.push('## Headline');
  lines.push('');
  lines.push(
    `Across ${formatCount(summary.totalRuns)} stored runs — ${summary.candidatesCount} candidates, two field orders, ` +
      `${summary.runsPerOrder} runs requested per call — ${pct(summary.meanModalShare)} of runs land on their ` +
      `candidate-order cell’s most common decision (95% CI ${pct(summary.ciLow)}–${pct(summary.ciHigh)}). ` +
      `${summary.orderSensitiveCount} of ${summary.candidatesCount} candidates change their leading decision when ` +
      `the field order is reversed; ${summary.candidateUnanimousCount} of ${summary.candidatesCount} give the same ` +
      `decision in every run.`,
  );
  lines.push('');
  lines.push('## Methods');
  lines.push('');
  lines.push(METHOD_NOTE);
  lines.push('');
  lines.push(
    `Study ${summary.id} ran against the ${summary.targetKind} target “${summary.targetName}”; status ` +
      `${summary.status}; ${summary.finishedBatches} of ${summary.totalBatches} batch calls succeeded` +
      `${summary.failedBatches > 0 ? ` (${summary.failedBatches} failed; failed batches are re-queued on resume)` : ''}.`,
  );
  lines.push('');
  lines.push('## Pre-registered thresholds and definitions');
  lines.push('');
  for (const threshold of THRESHOLDS) lines.push(`- ${threshold}`);
  lines.push('');
  lines.push('## Results');
  lines.push('');
  lines.push(
    `- Mean modal share: ${pct(summary.meanModalShare)} (95% CI ${pct(summary.ciLow)}–${pct(summary.ciHigh)}).`,
  );
  lines.push(
    `- Unanimous candidate-order cells: ${summary.unanimousCells} of ${summary.totalCells} (${pct(summary.unanimousCellRate)}).`,
  );
  lines.push(
    `- Order-sensitive candidates: ${summary.orderSensitiveCount} of ${summary.candidatesCount} (${pct(summary.orderSensitiveRate)}).`,
  );
  lines.push(
    `- Mean instability (100 minus modal-share, per candidate-order cell): ${(summary.meanInstability * 100).toFixed(1)}; ` +
      `${summary.zeroInstabilityCells} of ${summary.totalCells} cells are fully stable.`,
  );
  if (summary.meanOrderEffect !== null) {
    lines.push(
      `- Mean order effect (b − a, modal share under reversed order minus original): ${(summary.meanOrderEffect * 100).toFixed(1)} ` +
        `(near zero on average even though individual candidates flip).`,
    );
  }
  if (summary.meanTvDistance !== null) {
    lines.push(`- Mean total-variation distance between the two orders’ decision distributions: ${summary.meanTvDistance.toFixed(3)}.`);
  }
  lines.push(`- Decision mix across all runs: ${Object.entries(summary.decisionMix).map(([d, c]) => `${d} ${formatCount(c)}`).join(', ')}.`);
  if (input.guardrailBefore && input.guardrailSelected) {
    const before = input.guardrailBefore;
    const metrics = input.guardrailSelected.metrics;
    const config = input.guardrailSelected.config;
    lines.push('');
    lines.push(
      `### Deterministic guardrail (${config.minAgree} of ${config.sampleSize} runs per order${config.evidenceGate ? ', evidence gate on' : ', gate off'})`,
    );
    lines.push('');
    lines.push(
      `- Before: ${pct(before.consensusAgreement)} mean consensus agreement, ${pct(before.orderAgreementRate)} order agreement, ${pct(before.unanimousCandidateRate)} unanimous candidates.`,
    );
    lines.push(
      `- After: ${pct(metrics.coverage)} auto-decided, ${pct(metrics.reviewShare)} routed to human review, ` +
        `${metrics.autoAccuracy === null ? 'no auto decisions' : `${pct(metrics.autoAccuracy)} of auto decisions match pooled consensus`}, ` +
        `${pct(metrics.consistentShare)} of all candidates auto-decided and matching consensus.`,
    );
    const reasons = Object.entries(metrics.reviewReasons)
      .filter(([, count]) => count > 0)
      .map(([reason, count]) => `${reason} ${count}`);
    lines.push(`- Review reasons: ${reasons.length > 0 ? reasons.join(', ') : 'none'}.`);
  }
  lines.push('');
  lines.push('## Limitations');
  lines.push('');
  if (fixture) {
    lines.push(
      'This study used the local calibration fixture, a deterministic-in-shape but deliberately noisy synthetic signal. ' +
        'Its numbers verify the instrument; they are not measurements of the HyperQuark toy agent.',
    );
  } else {
    lines.push('The target is the live toy agent; it is not deterministic, so reruns sample the same decision distributions rather than replaying identical runs.');
  }
  lines.push(
    'The guardrail is evaluated post hoc on stored runs: its “accuracy” is agreement with pooled consensus, not ground truth about hiring outcomes.',
  );
  lines.push('');
  lines.push('## Traceability');
  lines.push('');
  lines.push(
    'Every number above is computed from the observations table of this study (one row per run) via the app’s ' +
      'metric library; the reproducibility bundle ships the frozen snapshot, raw CSV, this memo and SHA-256 hashes ' +
      'in its manifest so each figure traces to stored observations.',
  );
  return lines.join('\n');
}
