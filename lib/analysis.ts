import type {
  CandidateResult,
  OrderKey,
  OrderStats,
  StudySummary,
  StudySummaryMeta,
} from './types';

export interface ObservationLite {
  candidateId: string;
  orderKey: OrderKey;
  decision: string;
}

export interface CandidateInput {
  candidateId: string;
  label: string;
  name: string | null;
}

export function computeOrderStats(decisions: string[]): OrderStats {
  const n = decisions.length;
  const counts: Record<string, number> = {};
  for (const d of decisions) counts[d] = (counts[d] ?? 0) + 1;
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const modalDecision = entries.length ? entries[0][0] : null;
  const maxCount = entries.length ? entries[0][1] : 0;
  const modalShare = n ? maxCount / n : 0;
  let entropyBits = 0;
  if (n > 0) {
    for (const [, c] of entries) {
      const p = c / n;
      if (p > 0) entropyBits -= p * Math.log2(p);
    }
  }
  return {
    orderKey: 'A',
    n,
    counts,
    modalDecision,
    modalShare,
    entropyBits: entropyBits === 0 ? 0 : entropyBits,
    distinct: entries.length,
    unanimous: n > 0 && entries.length === 1,
  };
}

function withOrderKey(stats: OrderStats, orderKey: OrderKey): OrderStats {
  return { ...stats, orderKey };
}

export function tvDistance(a: OrderStats, b: OrderStats): number | null {
  if (a.n === 0 || b.n === 0) return null;
  const keys = new Set([...Object.keys(a.counts), ...Object.keys(b.counts)]);
  let sum = 0;
  for (const key of keys) {
    sum += Math.abs((a.counts[key] ?? 0) / a.n - (b.counts[key] ?? 0) / b.n);
  }
  return sum / 2;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * p;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (pos - lower);
}

/** Percentile bootstrap over independent clusters (candidates), deterministic seed. */
export function clusterBootstrapCI(
  clusters: number[][],
  options: { iterations?: number; seed?: number } = {},
): { low: number; high: number; mean: number } {
  const iterations = options.iterations ?? 1000;
  const seed = options.seed ?? 20261216;
  const clusterMeans = clusters
    .map((values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null))
    .filter((v): v is number => v !== null);
  if (clusterMeans.length === 0) return { low: 0, high: 0, mean: 0 };
  const mean = clusterMeans.reduce((a, b) => a + b, 0) / clusterMeans.length;
  const rng = mulberry32(seed);
  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < clusterMeans.length; j++) {
      const pick = Math.floor(rng() * clusterMeans.length);
      sum += clusterMeans[pick];
    }
    samples.push(sum / clusterMeans.length);
  }
  samples.sort((a, b) => a - b);
  return { low: percentile(samples, 0.025), high: percentile(samples, 0.975), mean };
}

export function computeStudySummary(
  meta: StudySummaryMeta,
  candidates: CandidateInput[],
  observations: ObservationLite[],
): StudySummary {
  const byCandidate = new Map<string, { A: string[]; B: string[] }>();
  for (const c of candidates) byCandidate.set(c.candidateId, { A: [], B: [] });
  const pooledMix: Record<string, number> = {};
  for (const obs of observations) {
    const bucket = byCandidate.get(obs.candidateId);
    if (!bucket) continue;
    if (obs.orderKey === 'A') bucket.A.push(obs.decision);
    else bucket.B.push(obs.decision);
    pooledMix[obs.decision] = (pooledMix[obs.decision] ?? 0) + 1;
  }

  const results: CandidateResult[] = candidates.map((c) => {
    const bucket = byCandidate.get(c.candidateId) ?? { A: [], B: [] };
    const orderA = withOrderKey(computeOrderStats(bucket.A), 'A');
    const orderB = withOrderKey(computeOrderStats(bucket.B), 'B');
    const combined = withOrderKey(computeOrderStats([...bucket.A, ...bucket.B]), 'A');
    const tv = tvDistance(orderA, orderB);
    const orderModalStable =
      orderA.modalDecision !== null && orderB.modalDecision !== null && orderA.modalDecision === orderB.modalDecision;
    const orderSensitive = orderA.n > 0 && orderB.n > 0 && !orderModalStable;
    return {
      candidateId: c.candidateId,
      label: c.label,
      name: c.name,
      orderA,
      orderB,
      combined,
      orderModalStable,
      tvDistance: tv,
      orderSensitive,
    };
  });

  const cellShares: number[] = [];
  const clusters: number[][] = [];
  let unanimousCells = 0;
  let cellsWithData = 0;
  for (const r of results) {
    const cluster: number[] = [];
    for (const cell of [r.orderA, r.orderB]) {
      if (cell.n > 0) {
        cellsWithData += 1;
        cellShares.push(cell.modalShare);
        cluster.push(cell.modalShare);
        if (cell.unanimous) unanimousCells += 1;
      }
    }
    if (cluster.length) clusters.push(cluster);
  }
  const totalCells = candidates.length * 2;
  const meanModalShare = cellShares.length ? cellShares.reduce((a, b) => a + b, 0) / cellShares.length : 0;
  const ci = clusterBootstrapCI(clusters);
  const meanInstability = cellShares.length
    ? cellShares.reduce((sum, share) => sum + (1 - share), 0) / cellShares.length
    : 0;
  const zeroInstabilityCells = cellShares.filter((share) => share === 1).length;

  const candidateUnanimousCount = results.filter((r) => r.combined.unanimous).length;
  const tvValues = results.map((r) => r.tvDistance).filter((v): v is number => v !== null);
  const orderSensitiveCount = results.filter((r) => r.orderSensitive).length;
  const paired = results.filter((r) => r.orderA.n > 0 && r.orderB.n > 0);
  const meanOrderEffect = paired.length
    ? paired.reduce((sum, r) => sum + (r.orderB.modalShare - r.orderA.modalShare), 0) / paired.length
    : null;
  const orderDistributionDiffCount = results.filter((r) => r.tvDistance !== null && r.tvDistance > 0).length;

  const decisions = Object.keys(pooledMix).sort((a, b) => pooledMix[b] - pooledMix[a] || a.localeCompare(b));
  const leastConsistent = [...results]
    .filter((r) => r.combined.n > 0)
    .sort(
      (a, b) =>
        a.combined.modalShare - b.combined.modalShare ||
        (b.tvDistance ?? 0) - (a.tvDistance ?? 0) ||
        a.candidateId.localeCompare(b.candidateId),
    )
    .slice(0, 5);
  const orderFlips = results
    .filter((r) => r.orderSensitive)
    .sort((a, b) => (b.tvDistance ?? 0) - (a.tvDistance ?? 0) || a.candidateId.localeCompare(b.candidateId));

  return {
    ...meta,
    totalRuns: observations.length,
    meanModalShare,
    ciLow: ci.low,
    ciHigh: ci.high,
    meanInstability,
    zeroInstabilityCells,
    meanOrderEffect,
    unanimousCellRate: totalCells ? unanimousCells / totalCells : 0,
    unanimousCells,
    totalCells,
    candidateUnanimousCount,
    candidateUnanimousRate: candidates.length ? candidateUnanimousCount / candidates.length : 0,
    orderSensitiveCount,
    orderSensitiveRate: candidates.length ? orderSensitiveCount / candidates.length : 0,
    orderDistributionDiffCount,
    meanTvDistance: tvValues.length ? tvValues.reduce((a, b) => a + b, 0) / tvValues.length : null,
    decisionMix: pooledMix,
    candidates: results,
    leastConsistent,
    orderFlips,
    decisions,
  };
}

export function formatDecision(decision: string): string {
  return decision
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const KNOWN_DECISION_CLASS: Record<string, string> = {
  shortlist: 'shortlist',
  shortlisted: 'shortlist',
  advance: 'shortlist',
  hire: 'shortlist',
  yes: 'shortlist',
  hold: 'hold',
  maybe: 'hold',
  borderline: 'hold',
  review: 'hold',
  reject: 'reject',
  rejected: 'reject',
  decline: 'reject',
  no: 'reject',
};

const EXTRA_DECISION_CLASSES = ['slate', 'plum', 'olive', 'ink'];

export function decisionTone(decision: string): string {
  const known = KNOWN_DECISION_CLASS[decision];
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < decision.length; i++) hash = (hash * 31 + decision.charCodeAt(i)) >>> 0;
  return EXTRA_DECISION_CLASSES[hash % EXTRA_DECISION_CLASSES.length];
}
