import {
  candidateSummaries,
  isShortlist,
  isValidDecision,
  type CandidateOrderSummary,
  type InstabilityInterval,
  type SampleRow,
} from './assessment';
import { checkTraceStructure } from './evidence';

export const ORDER_EFFECT_MATERIAL_THRESHOLD = 0.1;
export const MIN_VALID_RUNS_PER_ORDER = 10;
export const REVIEW_ACTION = 'independent_review';
export const REVIEW_NOTE =
  'Every flagged candidate is recommended for independent review, never automatic rejection. Candidates not flagged are not proven safe for autonomous hiring decisions: without validated qualification criteria and external accuracy evidence the agent remains a recommendation aid.';

export type ReviewReasonCode =
  | 'high_instability_a'
  | 'high_instability_b'
  | 'replicated_representation_sensitivity'
  | 'majority_reversal'
  | 'unresolved_classification'
  | 'procedural_inconsistency'
  | 'insufficient_evidence';

export interface ReviewReason {
  code: ReviewReasonCode;
  label: string;
  evidence: string;
}

export interface ReviewItem {
  candidateId: string;
  action: typeof REVIEW_ACTION;
  mandatoryInstabilityList: boolean;
  reasons: ReviewReason[];
}

export interface ReviewRecommendations {
  items: ReviewItem[];
  note: string;
  materialThreshold: number;
  minValidRunsPerOrder: number;
}

interface CellCounts {
  n: number;
  shortlist: number;
  minority: number;
  instability: number | null;
}

function cellCounts(rows: SampleRow[], candidateId: string, orderKey: 'A' | 'B'): CellCounts {
  const valid = rows
    .filter((r) => r.candidateId === candidateId && r.orderKey === orderKey)
    .map((r) => r.decision)
    .filter(isValidDecision);
  const n = valid.length;
  const shortlist = valid.filter(isShortlist).length;
  const minority = n > 0 ? Math.min(shortlist, n - shortlist) : 0;
  return { n, shortlist, minority, instability: n > 0 ? minority / n : null };
}

function fmtPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function fmtSigned(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(4)}`;
}

function majorityLabel(decision: string | null): string {
  return decision ?? 'tie/none';
}

export function buildReviewRecommendations(
  discovery: SampleRow[],
  replication: SampleRow[],
  intervals: InstabilityInterval[],
): ReviewRecommendations {
  const ids = [...new Set([...discovery, ...replication].map((r) => r.candidateId))].sort();
  const discMap = new Map<string, CandidateOrderSummary>(
    candidateSummaries(discovery).map((c) => [c.candidateId, c]),
  );
  const repMap = new Map<string, CandidateOrderSummary>(
    candidateSummaries(replication).map((c) => [c.candidateId, c]),
  );
  const intervalMap = new Map(intervals.map((i) => [i.candidateId, i]));
  const allRows = [...discovery, ...replication];

  const items: ReviewItem[] = [];
  for (const candidateId of ids) {
    const reasons: ReviewReason[] = [];
    const disc = discMap.get(candidateId);
    const rep = repMap.get(candidateId);
    const discA = cellCounts(discovery, candidateId, 'A');
    const discB = cellCounts(discovery, candidateId, 'B');
    const repA = cellCounts(replication, candidateId, 'A');
    const repB = cellCounts(replication, candidateId, 'B');

    const highA = discA.instability !== null && 5 * discA.minority >= discA.n;
    const highARep = repA.instability !== null && 5 * repA.minority >= repA.n;
    if (highA || highARep) {
      const parts: string[] = [];
      if (discA.instability !== null) {
        parts.push(
          `discovery Order A ${discA.minority}/${discA.n} = ${fmtPct(discA.instability)}${highA ? ' (at or above 0.20)' : ''}`,
        );
      }
      if (repA.instability !== null) {
        parts.push(
          `wave 2 Order A ${repA.minority}/${repA.n} = ${fmtPct(repA.instability)}${highARep ? ' (at or above 0.20)' : ''}`,
        );
      }
      reasons.push({
        code: 'high_instability_a',
        label: 'High Order A instability',
        evidence: parts.join('; '),
      });
    }

    const highB = discB.instability !== null && 5 * discB.minority >= discB.n;
    const highBRep = repB.instability !== null && 5 * repB.minority >= repB.n;
    if (highB || highBRep) {
      const parts: string[] = [];
      if (discB.instability !== null) {
        parts.push(
          `discovery Order B ${discB.minority}/${discB.n} = ${fmtPct(discB.instability)}${highB ? ' (at or above 0.20)' : ''}`,
        );
      }
      if (repB.instability !== null) {
        parts.push(
          `wave 2 Order B ${repB.minority}/${repB.n} = ${fmtPct(repB.instability)}${highBRep ? ' (at or above 0.20)' : ''}`,
        );
      }
      reasons.push({
        code: 'high_instability_b',
        label: 'High Order B instability',
        evidence: parts.join('; '),
      });
    }

    const dDiff = disc ? disc.signedOrderEffect : null;
    const rDiff = rep ? rep.signedOrderEffect : null;
    if (
      dDiff !== null &&
      rDiff !== null &&
      Math.sign(dDiff) === Math.sign(rDiff) &&
      Math.abs(dDiff) >= ORDER_EFFECT_MATERIAL_THRESHOLD &&
      Math.abs(rDiff) >= ORDER_EFFECT_MATERIAL_THRESHOLD
    ) {
      reasons.push({
        code: 'replicated_representation_sensitivity',
        label: 'Replicated material representation sensitivity',
        evidence: `B − A = ${fmtSigned(dDiff)} in discovery and ${fmtSigned(rDiff)} in wave 2 (same sign, both |B − A| ≥ ${ORDER_EFFECT_MATERIAL_THRESHOLD.toFixed(2)})`,
      });
    }

    const reversalParts: string[] = [];
    if (disc?.reversal) {
      reversalParts.push(`discovery majority ${majorityLabel(disc.majorityA)} (A) vs ${majorityLabel(disc.majorityB)} (B)`);
    }
    if (rep?.reversal) {
      reversalParts.push(`wave 2 majority ${majorityLabel(rep.majorityA)} (A) vs ${majorityLabel(rep.majorityB)} (B)`);
    }
    if (reversalParts.length > 0) {
      reasons.push({
        code: 'majority_reversal',
        label: 'Majority reversal',
        evidence: reversalParts.join('; '),
      });
    }

    const interval = intervalMap.get(candidateId);
    if (interval && interval.classification === 'unresolved') {
      reasons.push({
        code: 'unresolved_classification',
        label: 'Unresolved statistical classification',
        evidence: `Order A instability ${fmtPct(interval.instability)} with 95% Wilson instability bounds ${interval.lowerInstability.toFixed(3)}–${interval.upperInstability.toFixed(3)} straddling 0.20 (family-wise bounds ${interval.lowerInstabilitySimultaneous.toFixed(3)}–${interval.upperInstabilitySimultaneous.toFixed(3)}, ${interval.simultaneousClassification})`,
      });
    }

    const candidateRows = allRows.filter((r) => r.candidateId === candidateId);
    const issueCounts: Record<string, number> = {};
    let failedRuns = 0;
    for (const row of candidateRows) {
      const check = checkTraceStructure(row.decision, row.steps);
      if (check.ok) continue;
      failedRuns += 1;
      for (const issue of check.issues) issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
    }
    if (failedRuns > 0) {
      reasons.push({
        code: 'procedural_inconsistency',
        label: 'Verified procedural inconsistency',
        evidence: `${failedRuns} of ${candidateRows.length} runs failed the structural trace check (${Object.entries(issueCounts)
          .map(([code, count]) => `${code} × ${count}`)
          .join(', ')})`,
      });
    }

    if (
      discA.n < MIN_VALID_RUNS_PER_ORDER ||
      discB.n < MIN_VALID_RUNS_PER_ORDER ||
      repA.n < MIN_VALID_RUNS_PER_ORDER ||
      repB.n < MIN_VALID_RUNS_PER_ORDER
    ) {
      reasons.push({
        code: 'insufficient_evidence',
        label: 'Insufficient evidence for a reliable recommendation',
        evidence: `Valid runs below the ${MIN_VALID_RUNS_PER_ORDER}-per-order minimum: discovery A ${discA.n}, B ${discB.n}; wave 2 A ${repA.n}, B ${repB.n}`,
      });
    }

    if (reasons.length === 0) continue;
    items.push({
      candidateId,
      action: REVIEW_ACTION,
      mandatoryInstabilityList: Boolean(disc?.meetsThresholdA),
      reasons,
    });
  }

  return {
    items,
    note: REVIEW_NOTE,
    materialThreshold: ORDER_EFFECT_MATERIAL_THRESHOLD,
    minValidRunsPerOrder: MIN_VALID_RUNS_PER_ORDER,
  };
}
