import { isShortlist, isValidDecision, parseStepLabel, type SampleRow } from './assessment';
import { checkTraceStructure } from './evidence';

export interface PolicyOutcome {
  automated: boolean;
  decision: string | null;
}

export interface PolicyDefinition {
  id: string;
  label: string;
  description: string;
  executionsPerCandidate: number;
  evaluate: (
    candidateId: string,
    group: { A: SampleRow[]; B: SampleRow[] },
  ) => PolicyOutcome;
}

export interface PolicyMetrics {
  id: string;
  label: string;
  description: string;
  executionsPerCandidate: number;
  requestsPerCandidate: number;
  paretoEfficient: boolean;
  units: number;
  automated: number;
  abstained: number;
  coverage: number;
  abstentionRate: number;
  shortlistRateAmongAutomated: number;
  rejectRateAmongAutomated: number;
  referenceEvaluableUnits: number;
  heldOutReferenceMatches: number;
  heldOutReferenceAgreement: number | null;
  candidateAutomaticBothReplicates: number;
  repeatDisagreementRate: number | null;
  repeatDisagreementCount: number;
  repeatComparedCount: number;
  automateToAbstentionRate: number | null;
  automateToAbstentionCount: number;
  bothAbstainCount: number;
  totalExecutionsConsumed: number;
  executionsPerAutomatedDecision: number | null;
}

export interface PolicyComparison {
  referenceSource: 'held_out_replication';
  referenceNote: string;
  aggregationNote: string;
  replicateNote: string;
  paretoDimensions: string;
  policies: PolicyMetrics[];
}

function modal(decisions: string[]): { decision: string | null; count: number; tied: boolean } {
  const counts = new Map<string, number>();
  for (const d of decisions) counts.set(d, (counts.get(d) ?? 0) + 1);
  if (counts.size === 0) return { decision: null, count: 0, tied: false };
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (sorted.length > 1 && sorted[0][1] === sorted[1][1]) return { decision: null, count: sorted[0][1], tied: true };
  return { decision: sorted[0][0], count: sorted[0][1], tied: false };
}

function decisionsOf(rows: SampleRow[]): string[] {
  return rows.map((r) => r.decision).filter(isValidDecision);
}

function sampleFor(group: { A: SampleRow[]; B: SampleRow[] }, runA: number, runB: number): { A: SampleRow[]; B: SampleRow[] } {
  return { A: group.A.slice(0, runA), B: group.B.slice(0, runB) };
}

function structureOk(rows: SampleRow[]): boolean {
  return rows.every((r) => checkTraceStructure(r.decision, r.steps).ok);
}

function modalOutcome(decisions: string[], requireStructure: boolean, sampled: SampleRow[]): PolicyOutcome {
  if (decisions.length === 0) return { automated: false, decision: null };
  if (requireStructure && !structureOk(sampled)) return { automated: false, decision: null };
  const m = modal(decisions);
  if (m.decision === null) return { automated: false, decision: null };
  return { automated: true, decision: m.decision };
}

export const POLICIES: PolicyDefinition[] = [
  {
    id: 'single_call_order_a',
    label: 'Single call, Order A',
    description: 'One run in the original field order decides; never abstains.',
    executionsPerCandidate: 1,
    evaluate: (_cid, group) => {
      const first = sampleFor(group, 1, 0);
      const decision = first.A[0]?.decision;
      return decision && isValidDecision(decision) ? { automated: true, decision } : { automated: false, decision: null };
    },
  },
  {
    id: 'same_order_majority_5_a',
    label: 'Same-order majority (5 runs A)',
    description: 'Five runs in Order A; modal decision, abstain on a tie.',
    executionsPerCandidate: 5,
    evaluate: (_cid, group) => {
      const s = sampleFor(group, 5, 0);
      return modalOutcome(decisionsOf(s.A), false, s.A);
    },
  },
  {
    id: 'dual_order_majority_3x2',
    label: 'Dual-order majority (3 A + 3 B)',
    description: 'Modal decision from three runs in each order; automate only if both orders agree.',
    executionsPerCandidate: 6,
    evaluate: (_cid, group) => {
      const s = sampleFor(group, 3, 3);
      const a = modalOutcome(decisionsOf(s.A), false, s.A);
      const b = modalOutcome(decisionsOf(s.B), false, s.B);
      if (!a.automated || !b.automated || a.decision !== b.decision) return { automated: false, decision: null };
      return a;
    },
  },
  {
    id: 'dual_order_unanimous_3x2',
    label: 'Dual-order unanimous (3 A + 3 B)',
    description: 'All three runs in each order must agree and both orders must agree, else abstain.',
    executionsPerCandidate: 6,
    evaluate: (_cid, group) => {
      const s = sampleFor(group, 3, 3);
      const da = decisionsOf(s.A);
      const db = decisionsOf(s.B);
      if (da.length < 3 || db.length < 3) return { automated: false, decision: null };
      if (new Set(da).size !== 1 || new Set(db).size !== 1 || da[0] !== db[0]) return { automated: false, decision: null };
      return { automated: true, decision: da[0] };
    },
  },
  {
    id: 'dual_order_gate_5x2_k4',
    label: 'Dual-order k-of-n gate (5 A + 5 B, 4 of 5)',
    description: 'Each order needs a decision seen in at least 4 of 5 runs, and both orders must agree.',
    executionsPerCandidate: 10,
    evaluate: (_cid, group) => {
      const s = sampleFor(group, 5, 5);
      const da = decisionsOf(s.A);
      const db = decisionsOf(s.B);
      if (da.length < 5 || db.length < 5) return { automated: false, decision: null };
      const ma = modal(da);
      const mb = modal(db);
      if (ma.decision === null || mb.decision === null || ma.decision !== mb.decision) return { automated: false, decision: null };
      if (ma.count < 4 || mb.count < 4) return { automated: false, decision: null };
      return { automated: true, decision: ma.decision };
    },
  },
  {
    id: 'dual_order_unanimous_3x2_structural',
    label: 'Dual-order unanimous + structural trace check (3 A + 3 B)',
    description: 'Same as dual-order unanimous, plus every sampled run must pass the structural trace check.',
    executionsPerCandidate: 6,
    evaluate: (_cid, group) => {
      const s = sampleFor(group, 3, 3);
      const da = decisionsOf(s.A);
      const db = decisionsOf(s.B);
      if (da.length < 3 || db.length < 3) return { automated: false, decision: null };
      if (!structureOk(s.A) || !structureOk(s.B)) return { automated: false, decision: null };
      if (new Set(da).size !== 1 || new Set(db).size !== 1 || da[0] !== db[0]) return { automated: false, decision: null };
      return { automated: true, decision: da[0] };
    },
  },
];

function referenceDecision(group: { A: SampleRow[]; B: SampleRow[] } | undefined): string | null {
  if (!group) return null;
  const pooled = [...decisionsOf(group.A), ...decisionsOf(group.B)];
  if (pooled.length === 0) return null;
  return modal(pooled).decision;
}

export function evaluatePolicies(
  discovery: Record<string, { A: SampleRow[]; B: SampleRow[] }>,
  reference: Record<string, { A: SampleRow[]; B: SampleRow[] }>,
): PolicyComparison {
  const candidateIds = Object.keys(discovery).sort();
  const policies: PolicyMetrics[] = POLICIES.map((policy) => {
    const outcomesByCandidate = new Map<string, [PolicyOutcome, PolicyOutcome]>();
    for (const cid of candidateIds) {
      const group = discovery[cid];
      const nA = group.A.length;
      const nB = group.B.length;
      const halfA = Math.floor(nA / 2);
      const halfB = Math.floor(nB / 2);
      const g1 = { A: group.A.slice(0, halfA), B: group.B.slice(0, halfB) };
      const g2 = { A: group.A.slice(halfA), B: group.B.slice(halfB) };
      const o1 = policy.evaluate(cid, g1);
      const o2 = policy.evaluate(cid, g2);
      outcomesByCandidate.set(cid, [o1, o2]);
    }

    let automated = 0;
    let abstained = 0;
    let shortlistAuto = 0;
    let rejectAuto = 0;
    let refEvaluable = 0;
    let refMatches = 0;
    let bothAuto = 0;
    let disagree = 0;
    let autoToAbstain = 0;
    let bothAbstain = 0;
    for (const cid of candidateIds) {
      const [o1, o2] = outcomesByCandidate.get(cid)!;
      const ref = referenceDecision(reference[cid]);
      for (const o of [o1, o2]) {
        if (o.automated) {
          automated += 1;
          if (o.decision && isShortlist(o.decision)) shortlistAuto += 1;
          else if (o.decision) rejectAuto += 1;
          if (ref !== null) {
            refEvaluable += 1;
            if (o.decision === ref) refMatches += 1;
          }
        } else {
          abstained += 1;
        }
      }
      if (o1.automated && o2.automated) {
        bothAuto += 1;
        if (o1.decision !== o2.decision) disagree += 1;
      } else if (o1.automated || o2.automated) {
        autoToAbstain += 1;
      } else {
        bothAbstain += 1;
      }
    }
    const units = candidateIds.length * 2;
    const totalExecutionsConsumed = policy.executionsPerCandidate * units;
    return {
      id: policy.id,
      label: policy.label,
      description: policy.description,
      executionsPerCandidate: policy.executionsPerCandidate,
      requestsPerCandidate: policy.id.startsWith('dual_order') ? 2 : 1,
      paretoEfficient: false,
      units,
      automated,
      abstained,
      coverage: units ? automated / units : 0,
      abstentionRate: units ? abstained / units : 0,
      shortlistRateAmongAutomated: automated ? shortlistAuto / automated : 0,
      rejectRateAmongAutomated: automated ? rejectAuto / automated : 0,
      referenceEvaluableUnits: refEvaluable,
      heldOutReferenceMatches: refMatches,
      heldOutReferenceAgreement: refEvaluable ? refMatches / refEvaluable : null,
      candidateAutomaticBothReplicates: bothAuto,
      repeatDisagreementRate: bothAuto ? disagree / bothAuto : null,
      repeatDisagreementCount: disagree,
      repeatComparedCount: bothAuto,
      automateToAbstentionRate: candidateIds.length ? autoToAbstain / candidateIds.length : null,
      automateToAbstentionCount: autoToAbstain,
      bothAbstainCount: bothAbstain,
      totalExecutionsConsumed,
      executionsPerAutomatedDecision: automated ? totalExecutionsConsumed / automated : null,
    };
  });
  markParetoFrontier(policies);

  return {
    referenceSource: 'held_out_replication',
    referenceNote:
      'Reference decisions come from the independent replication wave (all stored replication runs per candidate, pooled over both orders; ties have no reference). Discovery runs are used only as policy inputs, so the comparison is disjoint.',
    aggregationNote:
      'Offline aggregation of stored runs: each policy draws runs from the first half of the discovery runs per order for replicate 1 and from the second half for replicate 2. Execution budgets are nominal stored runs; request counts and latencies are not part of this comparison.',
    replicateNote:
      'Repeat-policy disagreement compares the two disjoint replicate groups for each candidate; automate-to-abstention counts candidates where one replicate automated and the other abstained.',
    paretoDimensions:
      'Pareto efficiency (maximize coverage, maximize held-out reference agreement, minimize repeat-policy disagreement, minimize executions consumed). Agreement and repeat disagreement are compared only when defined for both policies.',
    policies,
  };
}

function dominates(a: PolicyMetrics, b: PolicyMetrics): boolean {
  let strictlyBetter = false;
  if (a.coverage < b.coverage) return false;
  if (a.coverage > b.coverage) strictlyBetter = true;
  if (a.executionsPerCandidate > b.executionsPerCandidate) return false;
  if (a.executionsPerCandidate < b.executionsPerCandidate) strictlyBetter = true;
  if (a.heldOutReferenceAgreement !== null && b.heldOutReferenceAgreement !== null) {
    if (a.heldOutReferenceAgreement < b.heldOutReferenceAgreement) return false;
    if (a.heldOutReferenceAgreement > b.heldOutReferenceAgreement) strictlyBetter = true;
  } else if (a.heldOutReferenceAgreement === null && b.heldOutReferenceAgreement !== null) {
    return false;
  } else if (a.heldOutReferenceAgreement !== null && b.heldOutReferenceAgreement === null) {
    strictlyBetter = true;
  }
  if (a.repeatDisagreementRate !== null && b.repeatDisagreementRate !== null) {
    if (a.repeatDisagreementRate > b.repeatDisagreementRate) return false;
    if (a.repeatDisagreementRate < b.repeatDisagreementRate) strictlyBetter = true;
  } else if (a.repeatDisagreementRate === null && b.repeatDisagreementRate !== null) {
    return false;
  } else if (a.repeatDisagreementRate !== null && b.repeatDisagreementRate === null) {
    strictlyBetter = true;
  }
  return strictlyBetter;
}

export function markParetoFrontier(policies: PolicyMetrics[]): void {
  for (const policy of policies) {
    policy.paretoEfficient = !policies.some((other) => other !== policy && dominates(other, policy));
  }
}

export function traceActionSummary(rows: SampleRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    for (const step of row.steps) {
      const action = parseStepLabel(step).action;
      counts[action] = (counts[action] ?? 0) + 1;
    }
  }
  return counts;
}
