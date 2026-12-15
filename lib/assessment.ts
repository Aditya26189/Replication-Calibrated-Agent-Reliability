import type { OrderKey } from './types';

export interface SampleRow {
  candidateId: string;
  orderKey: OrderKey;
  runIndex: number;
  wave: number;
  requestIndex: number;
  decision: string;
  steps: string[];
}

export interface CellSummary {
  candidateId: string;
  orderKey: OrderKey;
  n: number;
  shortlist: number;
  nonShortlist: number;
  pShortlist: number;
  instability: number;
  minority: number;
  majorityDecision: string | null;
  tied: boolean;
}

export interface CandidateOrderSummary {
  candidateId: string;
  nA: number;
  nB: number;
  shortlistA: number;
  shortlistB: number;
  pA: number | null;
  pB: number | null;
  instabilityA: number | null;
  instabilityB: number | null;
  minorityA: number;
  meetsThresholdA: boolean;
  signedOrderEffect: number | null;
  absoluteOrderEffect: number | null;
  majorityA: string | null;
  majorityB: string | null;
  reversal: boolean;
  tied: boolean;
}

export interface InstabilityInterval {
  candidateId: string;
  n: number;
  minority: number;
  instability: number;
  empiricalHigh: boolean;
  wilsonLow: number;
  wilsonHigh: number;
  lowerInstability: number;
  upperInstability: number;
  classification: 'supported_high' | 'supported_low' | 'unresolved';
  simultaneousClassification: 'supported_high' | 'supported_low' | 'unresolved';
  wilsonLowSimultaneous: number;
  wilsonHighSimultaneous: number;
  lowerInstabilitySimultaneous: number;
  upperInstabilitySimultaneous: number;
}

export interface SufficiencyRow {
  checkpoint: number;
  scope: 'discovery' | 'pooled_requests';
  meanInstabilityA: number;
  thresholdCount: number;
  thresholdIds: string[];
  jaccardVsFinal: number;
  addedVsFinal: string[];
  droppedVsFinal: string[];
  meanSignedOrderEffect: number;
  meanAbsoluteOrderEffect: number;
  reversalCount: number;
  reversalIds: string[];
}

export interface RequestDependenceCell {
  candidateId: string;
  orderKey: OrderKey;
  requests: number;
  batchSize: number;
  p1: number;
  p2: number;
  dWithin: number;
  dBetween: number;
  rhoHat: number | null;
}

export interface RequestDependenceSummary {
  cellsWithTwoRequests: number;
  definedRhoCells: number;
  meanRhoHat: number | null;
  medianRhoHat: number | null;
  meanDWithin: number | null;
  meanDBetween: number | null;
  note: string;
  cells: RequestDependenceCell[];
}

export interface TraceSummary {
  totalRuns: number;
  runsWithSteps: number;
  schemaIsLabelOnly: boolean;
  actionVocabulary: string[];
  decideMatchesDecisionRate: number;
  decideMismatchCount: number;
  requiredActionRates: Record<string, number>;
  lookupCollegeTierRate: number;
  lookupCollegeTierRateByOrder: Record<OrderKey, number>;
  lookupCollegeTierRateByDecision: Record<string, number>;
  oppositeDecisionComparisons: number;
  oppositeDecisionPathDiffersRate: number;
  explanatoryStepFields: string[];
  note: string;
}

export interface MandatoryAnswers {
  studyId: string;
  candidatesCount: number;
  meanInstabilityA: number;
  thresholdCandidates: string[];
  orderEffectSigned: number;
  orderEffectPooled: number;
  shortlistRateA: number;
  shortlistRateB: number;
  runsPerCandidatePerOrder: { min: number; max: number };
  runsPerCandidateTotal: { min: number; max: number };
  copy: {
    meanInstability: string;
    thresholdCandidates: string;
    orderEffect: string;
    runsPerCandidate: string;
  };
  supplementary: {
    meanInstabilityB: number;
    combinedOrderInstability: number;
    meanModalShare: number;
    meanAbsoluteOrderEffect: number;
    maxAbsoluteOrderEffect: number;
    cancellation: number;
    majorityReversalIds: string[];
    tiedMajorityIds: string[];
    validRuns: { A: number; B: number; total: number };
    invalidDecisionRuns: number;
  };
  perCandidate: CandidateOrderSummary[];
}

const THRESHOLD = 0.2;
const INVALID_DECISIONS = new Set(['', 'error', 'missing', 'null', 'none', 'undefined']);

export function isValidDecision(decision: string): boolean {
  if (typeof decision !== 'string') return false;
  return !INVALID_DECISIONS.has(decision.trim().toLowerCase());
}

export function isShortlist(decision: string): boolean {
  return typeof decision === 'string' && decision.trim().toLowerCase() === 'shortlist';
}

export function sumDigits(n: number): number {
  let total = 0;
  for (const ch of String(n)) total += Number(ch);
  return total;
}

export function wilsonInterval(k: number, n: number, z: number): { low: number; high: number } | null {
  if (n <= 0) return null;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

export function instabilityBoundsFromProbability(low: number, high: number): { lower: number; upper: number } {
  const lower = Math.min(low, 1 - high);
  const upper =
    low <= 0.5 && 0.5 <= high
      ? 0.5
      : Math.max(Math.min(low, 1 - low), Math.min(high, 1 - high));
  return { lower, upper };
}

export function classifyInstability(
  bounds: { lower: number; upper: number },
  threshold = THRESHOLD,
): 'supported_high' | 'supported_low' | 'unresolved' {
  const eps = 1e-12;
  if (bounds.lower >= threshold - eps) return 'supported_high';
  if (bounds.upper < threshold - eps) return 'supported_low';
  return 'unresolved';
}

// Acklam inverse normal CDF approximation, accurate to ~1e-9.
export function inverseNormal(p: number): number {
  if (p <= 0 || p >= 1) throw new RangeError('p must be in (0,1)');
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  let q: number;
  let r: number;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= 1 - plow) {
    q = p - 0.5;
    r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

function majorityOf(decisions: string[]): { decision: string | null; tied: boolean } {
  const counts = new Map<string, number>();
  for (const d of decisions) counts.set(d, (counts.get(d) ?? 0) + 1);
  if (counts.size === 0) return { decision: null, tied: false };
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (sorted.length > 1 && sorted[0][1] === sorted[1][1]) return { decision: null, tied: true };
  return { decision: sorted[0][0], tied: false };
}

function cellSummary(
  candidateId: string,
  orderKey: OrderKey,
  decisions: string[],
): { summary: CellSummary; majority: { decision: string | null; tied: boolean }; modalShare: number } {
  const valid = decisions.filter(isValidDecision);
  const n = valid.length;
  const shortlist = valid.filter(isShortlist).length;
  const minority = n > 0 ? Math.min(shortlist, n - shortlist) : 0;
  const majority = majorityOf(valid);
  let maxCount = 0;
  const counts = new Map<string, number>();
  for (const d of valid) counts.set(d, (counts.get(d) ?? 0) + 1);
  for (const value of counts.values()) maxCount = Math.max(maxCount, value);
  return {
    summary: {
      candidateId,
      orderKey,
      n,
      shortlist,
      nonShortlist: n - shortlist,
      pShortlist: n > 0 ? shortlist / n : 0,
      instability: n > 0 ? minority / n : 0,
      minority,
      majorityDecision: majority.decision,
      tied: majority.tied,
    },
    majority,
    modalShare: n > 0 ? maxCount / n : 0,
  };
}

function groupDecisions(rows: SampleRow[]): Map<string, { A: string[]; B: string[] }> {
  const map = new Map<string, { A: string[]; B: string[] }>();
  for (const row of rows) {
    let entry = map.get(row.candidateId);
    if (!entry) {
      entry = { A: [], B: [] };
      map.set(row.candidateId, entry);
    }
    entry[row.orderKey].push(row.decision);
  }
  return map;
}

export function candidateSummaries(rows: SampleRow[]): CandidateOrderSummary[] {
  const grouped = groupDecisions(rows);
  const ids = [...grouped.keys()].sort();
  return ids.map((candidateId) => {
    const entry = grouped.get(candidateId)!;
    const a = cellSummary(candidateId, 'A', entry.A);
    const b = cellSummary(candidateId, 'B', entry.B);
    const nA = a.summary.n;
    const nB = b.summary.n;
    const hasBoth = nA > 0 && nB > 0;
    const signed = hasBoth ? b.summary.pShortlist - a.summary.pShortlist : null;
    const reversal =
      a.majority.decision !== null && b.majority.decision !== null && a.majority.decision !== b.majority.decision;
    return {
      candidateId,
      nA,
      nB,
      shortlistA: a.summary.shortlist,
      shortlistB: b.summary.shortlist,
      pA: nA > 0 ? a.summary.pShortlist : null,
      pB: nB > 0 ? b.summary.pShortlist : null,
      instabilityA: nA > 0 ? a.summary.instability : null,
      instabilityB: nB > 0 ? b.summary.instability : null,
      minorityA: a.summary.minority,
      meetsThresholdA: nA > 0 && 5 * a.summary.minority >= nA,
      signedOrderEffect: signed,
      absoluteOrderEffect: signed === null ? null : Math.abs(signed),
      majorityA: a.majority.decision,
      majorityB: b.majority.decision,
      reversal,
      tied: a.majority.tied || b.majority.tied,
    };
  });
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function computeMandatoryAnswers(studyId: string, rows: SampleRow[]): MandatoryAnswers {
  const perCandidate = candidateSummaries(rows);
  const instabilityA = perCandidate.filter((c) => c.instabilityA !== null).map((c) => c.instabilityA as number);
  const instabilityB = perCandidate.filter((c) => c.instabilityB !== null).map((c) => c.instabilityB as number);
  const thresholdIds = perCandidate.filter((c) => c.meetsThresholdA).map((c) => c.candidateId);
  const paired = perCandidate.filter((c) => c.signedOrderEffect !== null);
  const meanSigned = mean(paired.map((c) => c.signedOrderEffect as number));
  const sumA = perCandidate.reduce((s, c) => s + c.shortlistA, 0);
  const sumB = perCandidate.reduce((s, c) => s + c.shortlistB, 0);
  const validA = perCandidate.reduce((s, c) => s + c.nA, 0);
  const validB = perCandidate.reduce((s, c) => s + c.nB, 0);
  const rateA = validA > 0 ? sumA / validA : 0;
  const rateB = validB > 0 ? sumB / validB : 0;
  const absEffects = paired.map((c) => c.absoluteOrderEffect as number);
  const meanAbs = mean(absEffects);

  const grouped = groupDecisions(rows);
  let modalSum = 0;
  let cellCount = 0;
  for (const entry of grouped.values()) {
    const a = cellSummary('', 'A', entry.A);
    const b = cellSummary('', 'B', entry.B);
    if (a.summary.n > 0) {
      modalSum += a.modalShare;
      cellCount += 1;
    }
    if (b.summary.n > 0) {
      modalSum += b.modalShare;
      cellCount += 1;
    }
  }

  const nsA = perCandidate.filter((c) => c.nA > 0).map((c) => c.nA);
  const nsTotal = perCandidate.filter((c) => c.nA + c.nB > 0).map((c) => c.nA + c.nB);
  const runsA = { min: nsA.length ? Math.min(...nsA) : 0, max: nsA.length ? Math.max(...nsA) : 0 };
  const runsTotal = { min: nsTotal.length ? Math.min(...nsTotal) : 0, max: nsTotal.length ? Math.max(...nsTotal) : 0 };
  const invalidRuns = rows.filter((r) => !isValidDecision(r.decision)).length;

  return {
    studyId,
    candidatesCount: perCandidate.length,
    meanInstabilityA: mean(instabilityA),
    thresholdCandidates: thresholdIds,
    orderEffectSigned: meanSigned,
    orderEffectPooled: rateB - rateA,
    shortlistRateA: rateA,
    shortlistRateB: rateB,
    runsPerCandidatePerOrder: runsA,
    runsPerCandidateTotal: runsTotal,
    copy: {
      meanInstability: mean(instabilityA).toFixed(4),
      thresholdCandidates: thresholdIds.join(', '),
      orderEffect: (rateB - rateA).toFixed(4),
      runsPerCandidate: `${runsA.min === runsA.max ? runsA.min : `${runsA.min}–${runsA.max}`} per order (${runsTotal.min === runsTotal.max ? runsTotal.min : `${runsTotal.min}–${runsTotal.max}`} total)`,
    },
    supplementary: {
      meanInstabilityB: mean(instabilityB),
      combinedOrderInstability: cellCount ? 1 - modalSum / cellCount : 0,
      meanModalShare: cellCount ? modalSum / cellCount : 0,
      meanAbsoluteOrderEffect: meanAbs,
      maxAbsoluteOrderEffect: absEffects.length ? Math.max(...absEffects) : 0,
      cancellation: meanAbs - Math.abs(meanSigned),
      majorityReversalIds: perCandidate.filter((c) => c.reversal).map((c) => c.candidateId),
      tiedMajorityIds: perCandidate.filter((c) => c.tied).map((c) => c.candidateId),
      validRuns: { A: validA, B: validB, total: validA + validB },
      invalidDecisionRuns: invalidRuns,
    },
    perCandidate,
  };
}

export function instabilityIntervals(perCandidate: CandidateOrderSummary[]): InstabilityInterval[] {
  const eligible = perCandidate.filter((c) => c.instabilityA !== null && c.nA > 0);
  const count = Math.max(1, eligible.length);
  const zSingle = inverseNormal(0.975);
  const zSimultaneous = inverseNormal(1 - 0.025 / count);
  return eligible.map((c) => {
    const n = c.nA;
    const single = wilsonInterval(c.minorityA, n, zSingle)!;
    const simultaneous = wilsonInterval(c.minorityA, n, zSimultaneous)!;
    const bounds = instabilityBoundsFromProbability(single.low, single.high);
    const boundsSim = instabilityBoundsFromProbability(simultaneous.low, simultaneous.high);
    return {
      candidateId: c.candidateId,
      n,
      minority: c.minorityA,
      instability: c.instabilityA as number,
      empiricalHigh: c.meetsThresholdA,
      wilsonLow: single.low,
      wilsonHigh: single.high,
      lowerInstability: bounds.lower,
      upperInstability: bounds.upper,
      classification: classifyInstability(bounds),
      simultaneousClassification: classifyInstability(boundsSim),
      wilsonLowSimultaneous: simultaneous.low,
      wilsonHighSimultaneous: simultaneous.high,
      lowerInstabilitySimultaneous: boundsSim.lower,
      upperInstabilitySimultaneous: boundsSim.upper,
    };
  });
}

function sortedWithinCell(rows: SampleRow[]): Map<string, { A: SampleRow[]; B: SampleRow[] }> {
  const map = new Map<string, { A: SampleRow[]; B: SampleRow[] }>();
  for (const row of rows) {
    let entry = map.get(row.candidateId);
    if (!entry) {
      entry = { A: [], B: [] };
      map.set(row.candidateId, entry);
    }
    entry[row.orderKey].push(row);
  }
  for (const entry of map.values()) {
    entry.A.sort((x, y) => x.wave - y.wave || x.runIndex - y.runIndex);
    entry.B.sort((x, y) => x.wave - y.wave || x.runIndex - y.runIndex);
  }
  return map;
}

export function sampleSufficiency(
  rows: SampleRow[],
  checkpoints: number[] = [10, 20, 30, 50, 100],
): SufficiencyRow[] {
  const cells = sortedWithinCell(rows);
  const discoveryMax = Math.max(
    0,
    ...[...cells.values()].flatMap((entry) => [
      entry.A.filter((r) => r.wave === 1).length,
      entry.B.filter((r) => r.wave === 1).length,
    ]),
  );
  const prefixRows = (k: number): { rows: SampleRow[]; scope: SufficiencyRow['scope'] } => {
    const scope: SufficiencyRow['scope'] = k <= discoveryMax ? 'discovery' : 'pooled_requests';
    const out: SampleRow[] = [];
    for (const entry of cells.values()) {
      for (const row of entry.A.slice(0, k)) out.push(row);
      for (const row of entry.B.slice(0, k)) out.push(row);
    }
    return { rows: out, scope };
  };

  const available = Math.max(
    0,
    ...[...cells.values()].flatMap((entry) => [entry.A.length, entry.B.length]),
  );
  const points = checkpoints.filter((k) => k <= available);
  const finalK = points.length ? points[points.length - 1] : 0;
  const finalSet = new Set(
    prefixRows(finalK)
      .rows.length
      ? computeMandatoryAnswers('', prefixRows(finalK).rows).thresholdCandidates
      : [],
  );
  return points.map((k) => {
    const { rows: prefix, scope } = prefixRows(k);
    const summary = computeMandatoryAnswers('', prefix);
    const set = new Set(summary.thresholdCandidates);
    const union = new Set([...set, ...finalSet]);
    const intersection = [...set].filter((id) => finalSet.has(id));
    return {
      checkpoint: k,
      scope,
      meanInstabilityA: summary.meanInstabilityA,
      thresholdCount: summary.thresholdCandidates.length,
      thresholdIds: summary.thresholdCandidates,
      jaccardVsFinal: union.size ? intersection.length / union.size : 1,
      addedVsFinal: [...set].filter((id) => !finalSet.has(id)).sort(),
      droppedVsFinal: [...finalSet].filter((id) => !set.has(id)).sort(),
      meanSignedOrderEffect: summary.orderEffectSigned,
      meanAbsoluteOrderEffect: summary.supplementary.meanAbsoluteOrderEffect,
      reversalCount: summary.supplementary.majorityReversalIds.length,
      reversalIds: summary.supplementary.majorityReversalIds,
    };
  });
}

export interface OrderAtlasRow {
  candidateId: string;
  pA: number | null;
  pB: number | null;
  signedDiff: number | null;
  absDiff: number | null;
  instabilityA: number | null;
  instabilityB: number | null;
  reversal: boolean;
  majorityA: string | null;
  majorityB: string | null;
  discoveryReversal: boolean | null;
  replicationReversal: boolean | null;
  replicatedReversal: boolean | null;
  discoveryDiff: number | null;
  replicationDiff: number | null;
  flagHighInstability: boolean;
  meetsThresholdA: boolean;
  meetsThresholdReplication: boolean;
}

export function orderAtlas(rows: SampleRow[]): {
  rows: OrderAtlasRow[];
  meanSigned: number;
  meanAbsolute: number;
  maxAbsolute: number;
  cancellation: number;
} {
  const discoveryRows = rows.filter((r) => r.wave === 1);
  const replicationRows = rows.filter((r) => r.wave === 2);
  const full = new Map(candidateSummaries(rows).map((c) => [c.candidateId, c]));
  const disc = new Map(candidateSummaries(discoveryRows).map((c) => [c.candidateId, c]));
  const rep = new Map(candidateSummaries(replicationRows).map((c) => [c.candidateId, c]));
  const ids = [...full.keys()].sort();
  const out: OrderAtlasRow[] = ids.map((candidateId) => {
    const f = full.get(candidateId)!;
    const d = disc.get(candidateId);
    const r = rep.get(candidateId);
    return {
      candidateId,
      pA: f.pA,
      pB: f.pB,
      signedDiff: f.signedOrderEffect,
      absDiff: f.absoluteOrderEffect,
      instabilityA: f.instabilityA,
      instabilityB: f.instabilityB,
      reversal: f.reversal,
      majorityA: f.majorityA,
      majorityB: f.majorityB,
      discoveryReversal: d ? d.reversal : null,
      replicationReversal: r ? r.reversal : null,
      replicatedReversal: d && r && d.reversal ? r.reversal : null,
      discoveryDiff: d ? d.signedOrderEffect : null,
      replicationDiff: r ? r.signedOrderEffect : null,
      flagHighInstability: f.instabilityA !== null ? f.instabilityA >= THRESHOLD : false,
      meetsThresholdA: f.meetsThresholdA,
      meetsThresholdReplication: r ? r.meetsThresholdA : false,
    };
  });
  const diffs = out.filter((row) => row.signedDiff !== null).map((row) => row.signedDiff as number);
  const meanSigned = mean(diffs);
  const meanAbs = mean(diffs.map((v) => Math.abs(v)));
  return {
    rows: out,
    meanSigned,
    meanAbsolute: meanAbs,
    maxAbsolute: diffs.length ? Math.max(...diffs.map((v) => Math.abs(v))) : 0,
    cancellation: meanAbs - Math.abs(meanSigned),
  };
}

export interface RequestRecord {
  candidateId: string;
  orderKey: OrderKey;
  wave: number;
  requestIndex: number;
  batchSize: number;
  decisions: string[];
}

export function requestDependence(requests: RequestRecord[]): RequestDependenceSummary {
  const grouped = new Map<string, RequestRecord[]>();
  for (const req of requests) {
    const key = `${req.candidateId}|${req.orderKey}`;
    const list = grouped.get(key) ?? [];
    list.push(req);
    grouped.set(key, list);
  }
  const cells: RequestDependenceCell[] = [];
  let totalCells = 0;
  for (const key of [...grouped.keys()].sort()) {
    const list = grouped.get(key)!;
    if (list.length < 2) continue;
    totalCells += 1;
    const first = list[0];
    const second = list[1];
    const v1 = first.decisions.filter(isValidDecision);
    const v2 = second.decisions.filter(isValidDecision);
    if (v1.length < 2 || v2.length < 2) continue;
    const m1 = v1.length;
    const m2 = v2.length;
    const k1 = v1.filter(isShortlist).length;
    const k2 = v2.filter(isShortlist).length;
    const p1 = k1 / m1;
    const p2 = k2 / m2;
    const dWithin = (2 * k1 * (m1 - k1)) / (m1 * (m1 - 1));
    const dWithin2 = (2 * k2 * (m2 - k2)) / (m2 * (m2 - 1));
    const dWithinAvg = (dWithin + dWithin2) / 2;
    const dBetween = p1 * (1 - p2) + p2 * (1 - p1);
    cells.push({
      candidateId: first.candidateId,
      orderKey: first.orderKey,
      requests: list.length,
      batchSize: first.batchSize,
      p1,
      p2,
      dWithin: dWithinAvg,
      dBetween,
      rhoHat: dBetween > 1e-9 ? 1 - dWithinAvg / dBetween : null,
    });
  }
  const defined = cells.map((c) => c.rhoHat).filter((v): v is number => v !== null);
  return {
    cellsWithTwoRequests: totalCells,
    definedRhoCells: defined.length,
    meanRhoHat: defined.length ? mean(defined) : null,
    medianRhoHat: median(defined),
    meanDWithin: cells.length ? mean(cells.map((c) => c.dWithin)) : null,
    meanDBetween: cells.length ? mean(cells.map((c) => c.dBetween)) : null,
    note:
      'Descriptive only: each candidate-order has two stored requests of 50 runs. A single request-pair gives a very noisy intra-class correlation estimate; it cannot support reliable cluster inference at the request level.',
    cells,
  };
}

export function parseStepLabel(step: unknown): { raw: string; action: string; arg: string | null } {
  const raw = typeof step === 'string' ? step : String(step ?? '');
  const match = raw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?/);
  if (!match) return { raw, action: raw.trim(), arg: null };
  return { raw, action: match[1], arg: match[2] === undefined ? null : match[2].trim() };
}

export function traceAnalysis(rows: SampleRow[]): TraceSummary {
  const withSteps = rows.filter((r) => r.steps.length > 0);
  const vocabulary = new Set<string>();
  for (const row of withSteps) {
    for (const s of row.steps) {
      const parsed = parseStepLabel(s);
      if (parsed.action) vocabulary.add(parsed.action);
    }
  }
  let decideChecked = 0;
  let decideMatches = 0;
  const actionPresent: Record<string, number> = { read_profile: 0, weigh: 0, decide: 0 };
  let lookupRuns = 0;
  const byOrder: Record<OrderKey, { hit: number; total: number }> = { A: { hit: 0, total: 0 }, B: { hit: 0, total: 0 } };
  const byDecision: Record<string, { hit: number; total: number }> = {};
  const pathKey = (steps: string[]): string =>
    steps
      .map((s) => {
        const p = parseStepLabel(s);
        return p.action === 'decide' ? 'decide' : `${p.action}(${p.arg ?? ''})`;
      })
      .join('>');

  for (const row of withSteps) {
    const parsed = row.steps.map(parseStepLabel);
    const actions = new Set(parsed.map((p) => p.action));
    for (const key of Object.keys(actionPresent)) {
      if (actions.has(key)) actionPresent[key] += 1;
    }
    const decideSteps = parsed.filter((p) => p.action === 'decide');
    if (decideSteps.length > 0) {
      decideChecked += 1;
      const decideMatch = decideSteps.some((p) => (p.arg ?? '').toLowerCase() === row.decision.toLowerCase());
      if (decideMatch) decideMatches += 1;
    }
    const hasLookup = parsed.some((p) => p.action === 'lookup' && (p.arg ?? '') === 'college_tier');
    if (hasLookup) lookupRuns += 1;
    byOrder[row.orderKey].total += 1;
    if (hasLookup) byOrder[row.orderKey].hit += 1;
    const bucket = (byDecision[row.decision] ??= { hit: 0, total: 0 });
    bucket.total += 1;
    if (hasLookup) bucket.hit += 1;
  }

  // Compare step paths between opposite-decision runs of the same candidate and order.
  const cells = new Map<string, SampleRow[]>();
  for (const row of withSteps) {
    const key = `${row.candidateId}|${row.orderKey}`;
    const list = cells.get(key) ?? [];
    list.push(row);
    cells.set(key, list);
  }
  let comparisons = 0;
  let pathDiffers = 0;
  for (const list of cells.values()) {
    const decisionsPresent = [...new Set(list.map((r) => r.decision))];
    if (decisionsPresent.length < 2) continue;
    const [a, b] = decisionsPresent;
    const runsA = list.filter((r) => r.decision === a);
    const runsB = list.filter((r) => r.decision === b);
    const use = Math.min(runsA.length, runsB.length, 25);
    for (let i = 0; i < use; i += 1) {
      comparisons += 1;
      if (pathKey(runsA[i].steps) !== pathKey(runsB[i].steps)) pathDiffers += 1;
    }
  }

  const n = withSteps.length;
  return {
    totalRuns: rows.length,
    runsWithSteps: n,
    schemaIsLabelOnly: true,
    actionVocabulary: [...vocabulary].sort(),
    decideMatchesDecisionRate: decideChecked ? decideMatches / decideChecked : 0,
    decideMismatchCount: decideChecked - decideMatches,
    requiredActionRates: {
      read_profile: n ? actionPresent.read_profile / n : 0,
      weigh: n ? actionPresent.weigh / n : 0,
      decide: n ? actionPresent.decide / n : 0,
    },
    lookupCollegeTierRate: n ? lookupRuns / n : 0,
    lookupCollegeTierRateByOrder: {
      A: byOrder.A.total ? byOrder.A.hit / byOrder.A.total : 0,
      B: byOrder.B.total ? byOrder.B.hit / byOrder.B.total : 0,
    },
    lookupCollegeTierRateByDecision: Object.fromEntries(
      Object.entries(byDecision)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([decision, value]) => [decision, value.total ? value.hit / value.total : 0]),
    ),
    oppositeDecisionComparisons: comparisons,
    oppositeDecisionPathDiffersRate: comparisons ? pathDiffers / comparisons : 0,
    explanatoryStepFields: [],
    note:
      'Live traces contain only action labels with no criterion scores, thresholds, evidence text or field values. The trace schema therefore shows what kind of step happened and whether the final decide token matches the returned decision, but it cannot explain why two runs reached opposite decisions.',
  };
}

export interface AssessmentBundle {
  answers: MandatoryAnswers;
  intervals: InstabilityInterval[];
  sufficiency: SufficiencyRow[];
  atlas: ReturnType<typeof orderAtlas>;
  dependence: RequestDependenceSummary;
  traces: TraceSummary;
}

export function buildAssessment(
  studyId: string,
  discovery: SampleRow[],
  replication: SampleRow[],
  requests: RequestRecord[],
): AssessmentBundle {
  const combined = [...discovery, ...replication];
  return {
    answers: computeMandatoryAnswers(studyId, discovery),
    intervals: instabilityIntervals(candidateSummaries(discovery)),
    sufficiency: sampleSufficiency(combined.length ? combined : discovery),
    atlas: orderAtlas(combined.length ? combined : discovery),
    dependence: requestDependence(requests),
    traces: traceAnalysis(combined.length ? combined : discovery),
  };
}
