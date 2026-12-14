import type {
  CandidateForensics,
  CandidateResult,
  DetailRun,
  FieldOrders,
  MinimalReproducer,
  OrderDiffPair,
  OrderForensics,
  OrderKey,
  PathSignature,
  ReproducerCall,
  ReproducerContrast,
  StepDiffOp,
  StepSequenceDiff,
  UnstableRunDiff,
  UnsupportedClaim,
} from './types';

export interface NormalizedStep {
  index: number;
  action: string;
  detail: string;
}

const MAX_UNSTABLE_DIFFS_PER_ORDER = 6;
const MAX_CLAIMS_RETURNED = 24;

const SKILL_LEXICON = new Set([
  'python',
  'sql',
  'docker',
  'aws',
  'kubernetes',
  'postgresql',
  'postgres',
  'redis',
  'go',
  'golang',
  'spark',
  'airflow',
  'kafka',
  'java',
  'javascript',
  'typescript',
  'react',
  'node',
  'nodejs',
  'rust',
  'terraform',
  'gcp',
  'azure',
  'excel',
  'tableau',
  'linux',
  'git',
  'graphql',
  'mongodb',
  'mysql',
  'django',
  'flask',
  'spring',
  'ruby',
  'php',
  'scala',
  'hadoop',
  'snowflake',
  'databricks',
  'nlp',
  'pytorch',
  'tensorflow',
]);

export function normalizeStep(step: unknown, index: number): NormalizedStep {
  if (typeof step === 'string') return { index, action: `step ${index + 1}`, detail: step };
  if (step && typeof step === 'object' && !Array.isArray(step)) {
    const obj = step as Record<string, unknown>;
    const action = String(obj.action ?? obj.type ?? obj.name ?? obj.step ?? `step ${index + 1}`);
    const detail =
      obj.detail ??
      obj.observation ??
      obj.text ??
      obj.message ??
      obj.reasoning ??
      obj.rationale ??
      obj.evidence ??
      obj.value;
    if (detail !== undefined) {
      return { index, action, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) };
    }
    return { index, action, detail: JSON.stringify(obj) };
  }
  return { index, action: `step ${index + 1}`, detail: JSON.stringify(step) };
}

export function normalizeSteps(steps: unknown[]): NormalizedStep[] {
  return steps.map((step, index) => normalizeStep(step, index));
}

function actionToken(action: string): string {
  return action.trim().toLowerCase().replace(/\s+/g, '_');
}

export function actionPath(steps: unknown[]): string[] {
  return normalizeSteps(steps).map((step) => actionToken(step.action));
}

function lcsTable(a: string[], b: string[]): number[][] {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  return dp;
}

/** Align two step sequences by action (LCS). Left is the baseline; right is the comparison. */
export function alignStepSequences(leftSteps: unknown[], rightSteps: unknown[]): StepSequenceDiff {
  const left = normalizeSteps(leftSteps);
  const right = normalizeSteps(rightSteps);
  const leftTokens = left.map((step) => actionToken(step.action));
  const rightTokens = right.map((step) => actionToken(step.action));
  const dp = lcsTable(leftTokens, rightTokens);
  const ops: StepDiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (leftTokens[i] === rightTokens[j]) {
      const sameDetail = left[i].detail === right[j].detail;
      ops.push({
        kind: sameDetail ? 'same' : 'changed',
        leftIndex: i,
        rightIndex: j,
        leftAction: left[i].action,
        rightAction: right[j].action,
        leftDetail: left[i].detail,
        rightDetail: right[j].detail,
      });
      i++;
      j++;
    } else if (dp[i][j + 1] >= dp[i + 1][j]) {
      ops.push({
        kind: 'extra',
        leftIndex: null,
        rightIndex: j,
        leftAction: null,
        rightAction: right[j].action,
        leftDetail: null,
        rightDetail: right[j].detail,
      });
      j++;
    } else {
      ops.push({
        kind: 'missing',
        leftIndex: i,
        rightIndex: null,
        leftAction: left[i].action,
        rightAction: null,
        leftDetail: left[i].detail,
        rightDetail: null,
      });
      i++;
    }
  }
  while (i < left.length) {
    ops.push({
      kind: 'missing',
      leftIndex: i,
      rightIndex: null,
      leftAction: left[i].action,
      rightAction: null,
      leftDetail: left[i].detail,
      rightDetail: null,
    });
    i++;
  }
  while (j < right.length) {
    ops.push({
      kind: 'extra',
      leftIndex: null,
      rightIndex: j,
      leftAction: null,
      rightAction: right[j].action,
      leftDetail: null,
      rightDetail: right[j].detail,
    });
    j++;
  }
  const identicalPath = ops.every((op) => op.kind === 'same' || op.kind === 'changed');
  const identicalDetails = ops.every((op) => op.kind === 'same');
  const firstDivergenceIndex = ops.findIndex((op) => op.kind !== 'same');
  const firstPathDivergenceIndex = ops.findIndex((op) => op.kind === 'missing' || op.kind === 'extra');
  return {
    ops,
    leftPath: leftTokens,
    rightPath: rightTokens,
    identicalPath,
    identicalDetails,
    firstDivergenceIndex: firstDivergenceIndex === -1 ? null : firstDivergenceIndex,
    firstPathDivergenceIndex: firstPathDivergenceIndex === -1 ? null : firstPathDivergenceIndex,
  };
}

function modalDecisionOf(runs: DetailRun[]): { decision: string | null; distinct: number } {
  const counts = new Map<string, number>();
  for (const run of runs) counts.set(run.decision, (counts.get(run.decision) ?? 0) + 1);
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { decision: entries.length ? entries[0][0] : null, distinct: entries.length };
}

function representativeRun(runs: DetailRun[], modalDecision: string | null): DetailRun | null {
  if (runs.length === 0) return null;
  return runs.find((run) => run.decision === modalDecision) ?? runs[0];
}

function buildOrderForensics(orderKey: OrderKey, runs: DetailRun[]): OrderForensics {
  const { decision: modalDecision, distinct: distinctDecisions } = modalDecisionOf(runs);
  const baseline = representativeRun(runs, modalDecision);

  const signatureMap = new Map<string, PathSignature>();
  for (const run of runs) {
    const path = actionPath(run.steps);
    const key = path.join('>');
    const existing = signatureMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.decisions[run.decision] = (existing.decisions[run.decision] ?? 0) + 1;
    } else {
      signatureMap.set(key, { path, count: 1, decisions: { [run.decision]: 1 } });
    }
  }
  const signatures = [...signatureMap.values()].sort(
    (a, b) => b.count - a.count || a.path.join('>').localeCompare(b.path.join('>')),
  );

  if (!baseline) {
    return {
      orderKey,
      runCount: 0,
      modalDecision: null,
      distinctDecisions: 0,
      baselineRunIndex: null,
      baselineDecision: null,
      unstableRunCount: 0,
      decisionDivergentCount: 0,
      pathDivergentCount: 0,
      unstableRuns: [],
      omittedUnstableCount: 0,
      signatures,
    };
  }

  const unstable: UnstableRunDiff[] = [];
  let decisionDivergentCount = 0;
  let pathDivergentCount = 0;
  for (const run of runs) {
    const diff = alignStepSequences(baseline.steps, run.steps);
    const decisionDivergent = run.decision !== baseline.decision;
    const pathDivergent = !diff.identicalPath;
    if (decisionDivergent) decisionDivergentCount += 1;
    if (pathDivergent) pathDivergentCount += 1;
    if (decisionDivergent || pathDivergent) {
      unstable.push({
        runIndex: run.runIndex,
        decision: run.decision,
        decisionDivergent,
        pathDivergent,
        diff,
      });
    }
  }
  unstable.sort(
    (a, b) =>
      Number(b.decisionDivergent) - Number(a.decisionDivergent) ||
      Number(b.pathDivergent) - Number(a.pathDivergent) ||
      a.runIndex - b.runIndex,
  );
  const shown = unstable.slice(0, MAX_UNSTABLE_DIFFS_PER_ORDER);

  return {
    orderKey,
    runCount: runs.length,
    modalDecision,
    distinctDecisions,
    baselineRunIndex: baseline.runIndex,
    baselineDecision: baseline.decision,
    unstableRunCount: unstable.length,
    decisionDivergentCount,
    pathDivergentCount,
    unstableRuns: shown,
    omittedUnstableCount: unstable.length - shown.length,
    signatures,
  };
}

function skillSetOf(fields: Record<string, unknown>): Set<string> {
  const raw = fields.skills;
  const items = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === 'string'
      ? raw.split(/[,;/|]/)
      : [];
  return new Set(items.map((item) => item.toLowerCase().trim()).filter(Boolean));
}

function splitList(text: string): string[] {
  return text
    .split(/[,;]/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0 && !['none', 'n/a', 'na', '-', 'nothing'].includes(item));
}

function educationClaims(detail: string): Array<{ claim: string; expected: RegExp; label: string }> {
  const found: Array<{ claim: string; expected: RegExp; label: string }> = [];
  const bachelorClaim = detail.match(/\b(bachelor(?:'s)?(?:\s+degree)?|b\.?\s?tech|btech|b\.\s?e\.|b\.?\s?sc|bsc)\b/i);
  if (bachelorClaim) {
    found.push({
      claim: bachelorClaim[0],
      expected: /bachelor|b\.?\s?tech|btech|b\.\s?e\.|b\.?\s?sc|bsc/i,
      label: 'bachelor',
    });
  }
  const masterClaim = detail.match(/\b(master(?:'s)?(?:\s+degree)?|m\.?\s?tech|mtech|m\.?\s?sc|msc|mba)\b/i);
  if (masterClaim) {
    found.push({
      claim: masterClaim[0],
      expected: /master|m\.?\s?tech|mtech|m\.?\s?sc|msc|mba/i,
      label: 'master',
    });
  }
  const phdClaim = detail.match(/\b(ph\.?\s?d\.?|phd|doctorate|doctoral)\b/i);
  if (phdClaim) {
    found.push({
      claim: phdClaim[0],
      expected: /ph\.?\s?d|phd|doctorate|doctoral/i,
      label: 'doctorate',
    });
  }
  return found;
}

/** Check one step's text against the candidate's stored fields. */
export function findUnsupportedClaims(
  orderKey: OrderKey,
  runIndex: number,
  steps: unknown[],
  fields: Record<string, unknown>,
): UnsupportedClaim[] {
  const normalized = normalizeSteps(steps);
  const skills = skillSetOf(fields);
  const skillList = [...skills].sort().join(', ') || '(none)';
  const fieldKeys = new Set(Object.keys(fields));
  const yearsRaw = fields.years_experience;
  const years = yearsRaw === undefined || yearsRaw === null || yearsRaw === '' ? null : Number(yearsRaw);
  const candidateYears = years !== null && Number.isFinite(years) ? years : null;
  const education = String(fields.education ?? '');
  const claims: UnsupportedClaim[] = [];

  for (const step of normalized) {
    const detail = step.detail;
    const seen = new Set<string>();
    const add = (claim: string, field: string, expected: string, reason: string) => {
      const key = `${field}|${claim.toLowerCase()}|${reason}`;
      if (seen.has(key)) return;
      seen.add(key);
      claims.push({
        orderKey,
        runIndex,
        stepIndex: step.index,
        action: step.action,
        claim,
        field,
        expected,
        reason,
      });
    };

    const readMatch = detail.match(/fields?\s+(?:in|by)\s+order\s*:\s*(.+)$/i);
    if (readMatch) {
      const rawKeys = readMatch[1].includes('->')
        ? readMatch[1].split('->')
        : readMatch[1].split(',');
      for (const rawKey of rawKeys) {
        const key = rawKey.trim().replace(/[.;]+$/, '');
        if (!key || /\s/.test(key)) continue;
        if (!fieldKeys.has(key)) {
          add(
            key,
            'fields',
            [...fieldKeys].join(', '),
            `Step lists field "${key}", which is not present in the stored candidate record.`,
          );
        }
      }
    }

    const matchedMatch = detail.match(/matched\s+(?:required|requirements?|skills?)(?:\s*\([^)]*\))?\s*:\s*([^;.]+)/i);
    if (matchedMatch) {
      for (const item of splitList(matchedMatch[1])) {
        if (!skills.has(item)) {
          add(
            item,
            'skills',
            skillList,
            `Step says "${item}" matched, but it is not in the candidate's skills field.`,
          );
        }
      }
    }

    const missingMatch = detail.match(/missing(?:\s+(?:required|requirements?|skills?))?\s*:\s*([^;.]+)/i);
    if (missingMatch) {
      for (const item of splitList(missingMatch[1])) {
        if (skills.has(item)) {
          add(
            item,
            'skills',
            skillList,
            `Step says "${item}" is missing, but the candidate's skills field includes it.`,
          );
        }
      }
    }

    const positiveSkill = /\b(?:has|have|possesses|brings|with|proficient in|skilled in|experienced in|experience in|experience with|matched)\s+(?:strong\s+|hands-on\s+|solid\s+|good\s+)?([a-z][a-z0-9+#.-]{1,20})\b/gi;
    for (const match of detail.matchAll(positiveSkill)) {
      const token = match[1].toLowerCase();
      if (SKILL_LEXICON.has(token) && !skills.has(token)) {
        add(
          token,
          'skills',
          skillList,
          `Step implies the candidate has "${token}", but it is not in the candidate's skills field.`,
        );
      }
    }

    const negativeSkill = /\b(?:no|lacks?|lacking|without|missing|absent)\s+(?:any\s+)?([a-z][a-z0-9+#.-]{1,20})\b/gi;
    for (const match of detail.matchAll(negativeSkill)) {
      const token = match[1].toLowerCase();
      if (SKILL_LEXICON.has(token) && skills.has(token)) {
        add(
          token,
          'skills',
          skillList,
          `Step says the candidate has no "${token}", but the candidate's skills field includes it.`,
        );
      }
    }

    if (candidateYears !== null) {
      const yearsPattern = /\b(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b/gi;
      for (const match of detail.matchAll(yearsPattern)) {
        const claimed = Number(match[1]);
        if (Number.isFinite(claimed) && claimed > candidateYears) {
          add(
            match[0].trim(),
            'years_experience',
            String(candidateYears),
            `Step claims ${match[0].trim()}, but the candidate's years_experience is ${candidateYears}.`,
          );
        }
      }
    }

    for (const edu of educationClaims(detail)) {
      if (!edu.expected.test(education)) {
        add(
          edu.claim,
          'education',
          education || '(missing)',
          `Step mentions a ${edu.label} credential, but the candidate's education field does not support it.`,
        );
      }
    }
  }

  return claims;
}

function orderedCandidate(fields: Record<string, unknown>, keys: string[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const present = Object.keys(fields);
  if (keys) {
    for (const key of keys) {
      if (key in fields && !(key in out)) out[key] = fields[key];
    }
  }
  for (const key of present) {
    if (!(key in out)) out[key] = fields[key];
  }
  return out;
}

function minRunsForDisagreement(runs: DetailRun[]): number {
  if (runs.length < 2) return Math.max(2, runs.length);
  const first = runs[0].decision;
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].decision !== first) return Math.min(50, i + 1);
  }
  return 2;
}

function contrastEntry(orderKey: OrderKey, run: DetailRun): ReproducerContrast {
  return {
    orderKey,
    runIndex: run.runIndex,
    decision: run.decision,
    path: actionPath(run.steps),
  };
}

function buildReproducer(
  fields: Record<string, unknown>,
  orders: FieldOrders,
  runs: { A: DetailRun[]; B: DetailRun[] },
  orderA: OrderForensics,
  orderB: OrderForensics,
  result: CandidateResult | null,
): MinimalReproducer | null {
  const aVaries = orderA.distinctDecisions > 1;
  const bVaries = orderB.distinctDecisions > 1;
  const withinOrder = aVaries || bVaries;
  const orderFlip =
    result?.orderSensitive ??
    (orderA.modalDecision !== null && orderB.modalDecision !== null && orderA.modalDecision !== orderB.modalDecision);
  if (!withinOrder && !orderFlip) return null;

  const keyOrder: Record<OrderKey, string[]> = {
    A: orders.A.length ? orders.A : Object.keys(fields),
    B: orders.B.length ? orders.B : [...Object.keys(fields)].reverse(),
  };
  const primary: OrderKey = aVaries && bVaries
    ? orderA.distinctDecisions >= orderB.distinctDecisions
      ? 'A'
      : 'B'
    : aVaries
      ? 'A'
      : 'B';

  const kind: MinimalReproducer['kind'] = withinOrder && orderFlip ? 'both' : withinOrder ? 'within_order' : 'order_flip';
  const callOrders: OrderKey[] = kind === 'within_order' ? [primary] : ['A', 'B'];
  const runsFor: Record<OrderKey, number> = {
    A: aVaries ? minRunsForDisagreement(runs.A) : 1,
    B: bVaries ? minRunsForDisagreement(runs.B) : 1,
  };
  if (kind === 'order_flip') {
    runsFor.A = 1;
    runsFor.B = 1;
  }

  const calls: ReproducerCall[] = callOrders.map((orderKey) => {
    const candidate = orderedCandidate(fields, keyOrder[orderKey]);
    const callRuns = runsFor[orderKey];
    return {
      orderKey,
      runs: callRuns,
      body: { candidate, runs: callRuns },
    };
  });

  const contrast: ReproducerContrast[] = [];
  if (withinOrder) {
    const list = runs[primary];
    const first = list[0];
    const different = list.find((run) => run.decision !== first.decision);
    if (first) contrast.push(contrastEntry(primary, first));
    if (different) contrast.push(contrastEntry(primary, different));
  }
  if (orderFlip) {
    const repA = representativeRun(runs.A, orderA.modalDecision);
    const repB = representativeRun(runs.B, orderB.modalDecision);
    for (const entry of [
      repA ? contrastEntry('A', repA) : null,
      repB ? contrastEntry('B', repB) : null,
    ]) {
      if (!entry) continue;
      const duplicate = contrast.some(
        (c) => c.orderKey === entry.orderKey && c.runIndex === entry.runIndex,
      );
      if (!duplicate) contrast.push(entry);
    }
  }

  const notes: string[] = [];
  if (withinOrder) {
    const forensics = primary === 'A' ? orderA : orderB;
    notes.push(
      `Order ${primary} produced ${forensics.distinctDecisions} different decisions across ${forensics.runCount} stored runs; the shortest stored prefix containing two different decisions is ${runsFor[primary]} runs.`,
    );
  }
  if (orderFlip) {
    notes.push(
      `Order A's modal decision is "${orderA.modalDecision ?? '—'}" and Order B's is "${orderB.modalDecision ?? '—'}"; one run per order is enough to reproduce the flip if the agent repeats its modal behaviour.`,
    );
  }
  notes.push('Re-running this request does not guarantee the same split; the stored runs are the evidence.');

  return {
    kind,
    orders: callOrders,
    runsPerCall: Math.max(...calls.map((call) => call.runs)),
    calls,
    contrast,
    notes,
  };
}

export interface ForensicsInput {
  runs: { A: DetailRun[]; B: DetailRun[] };
  fields: Record<string, unknown>;
  orders?: FieldOrders;
  result?: CandidateResult | null;
}

export function buildCandidateForensics(input: ForensicsInput): CandidateForensics {
  const { runs, fields, result = null } = input;
  const storedKeys = Object.keys(fields);
  const orders: FieldOrders = {
    A: input.orders?.A?.length ? input.orders.A : storedKeys,
    B: input.orders?.B?.length ? input.orders.B : [...storedKeys].reverse(),
  };

  const orderA = buildOrderForensics('A', runs.A);
  const orderB = buildOrderForensics('B', runs.B);

  const repA = representativeRun(runs.A, orderA.modalDecision);
  const repB = representativeRun(runs.B, orderB.modalDecision);
  let orderDiff: StepSequenceDiff | null = null;
  let orderDiffPair: OrderDiffPair | null = null;
  if (repA && repB) {
    orderDiff = alignStepSequences(repA.steps, repB.steps);
    orderDiffPair = {
      A: { runIndex: repA.runIndex, decision: repA.decision },
      B: { runIndex: repB.runIndex, decision: repB.decision },
    };
  }

  const allClaims: UnsupportedClaim[] = [];
  let checkedRuns = 0;
  let checkedSteps = 0;
  for (const orderKey of ['A', 'B'] as const) {
    for (const run of runs[orderKey]) {
      checkedRuns += 1;
      checkedSteps += run.steps.length;
      allClaims.push(...findUnsupportedClaims(orderKey, run.runIndex, run.steps, fields));
    }
  }

  return {
    orderA,
    orderB,
    orderDiff,
    orderDiffPair,
    orderPathDivergent: orderDiff ? !orderDiff.identicalPath : false,
    claims: allClaims.slice(0, MAX_CLAIMS_RETURNED),
    claimsTotal: allClaims.length,
    claimsCheckedRuns: checkedRuns,
    claimsCheckedSteps: checkedSteps,
    reproducer: buildReproducer(fields, orders, runs, orderA, orderB, result),
  };
}
