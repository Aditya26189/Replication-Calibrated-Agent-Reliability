import { parseStepLabel } from './assessment';
import { findUnsupportedClaims } from './forensics';
import type { OrderKey, UnsupportedClaim } from './types';

export interface StructuralIssue {
  code:
    | 'no_steps'
    | 'malformed_step'
    | 'unexpected_action'
    | 'missing_read_profile'
    | 'missing_weigh'
    | 'missing_decide'
    | 'duplicate_decide'
    | 'decide_not_terminal'
    | 'decide_mismatch';
  detail: string;
}

export interface StructuralCheck {
  ok: boolean;
  issues: StructuralIssue[];
}

export interface EvidenceGateResult {
  ok: boolean;
  structural: StructuralCheck;
  claims: UnsupportedClaim[];
  scopeNote: string;
}

const KNOWN_ACTIONS = new Set(['read_profile', 'weigh', 'lookup', 'decide']);

export const EVIDENCE_GATE_SCOPE =
  'Structural trace check: verifies that steps exist and parse, that read_profile, at least one weigh and exactly one terminal decide step are present with decide(arg) matching the returned decision, and flags prose claims contradicted by candidate fields when steps carry text. Label-only traces cannot be checked for factual grounding because they contain no criterion scores, thresholds or evidence.';

export function checkTraceStructure(decision: string, steps: unknown[]): StructuralCheck {
  const issues: StructuralIssue[] = [];
  if (!Array.isArray(steps) || steps.length === 0) {
    return { ok: false, issues: [{ code: 'no_steps', detail: 'No steps were returned for this run.' }] };
  }
  const parsed: Array<{ action: string; arg: string | null }> = [];
  for (let i = 0; i < steps.length; i += 1) {
    const raw = steps[i];
    if (typeof raw !== 'string' || raw.trim() === '') {
      issues.push({ code: 'malformed_step', detail: `Step ${i + 1} is not a non-empty string.` });
      continue;
    }
    const p = parseStepLabel(raw);
    if (!p.action || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.action)) {
      issues.push({ code: 'malformed_step', detail: `Step ${i + 1} "${raw.slice(0, 40)}" cannot be parsed as action(arg).` });
      continue;
    }
    if (!KNOWN_ACTIONS.has(p.action)) {
      issues.push({ code: 'unexpected_action', detail: `Step ${i + 1} uses unknown action "${p.action}".` });
    }
    parsed.push({ action: p.action, arg: p.arg });
  }

  const actions = parsed.map((p) => p.action);
  if (!actions.includes('read_profile')) {
    issues.push({ code: 'missing_read_profile', detail: 'No read_profile step present.' });
  }
  if (!actions.includes('weigh')) {
    issues.push({ code: 'missing_weigh', detail: 'No weigh step present.' });
  }
  const decideIndices = actions.map((a, i) => (a === 'decide' ? i : -1)).filter((i) => i >= 0);
  if (decideIndices.length === 0) {
    issues.push({ code: 'missing_decide', detail: 'No decide step present.' });
  } else if (decideIndices.length > 1) {
    issues.push({ code: 'duplicate_decide', detail: `Found ${decideIndices.length} decide steps.` });
  }
  if (decideIndices.length >= 1) {
    const last = decideIndices[decideIndices.length - 1];
    if (last !== parsed.length - 1) {
      issues.push({ code: 'decide_not_terminal', detail: 'A step appears after the decide step.' });
    }
    const decideArg = (parsed[last].arg ?? '').trim().toLowerCase();
    const normalizedDecision = String(decision ?? '').trim().toLowerCase();
    if (decideArg !== normalizedDecision) {
      issues.push({
        code: 'decide_mismatch',
        detail: `decide(${parsed[last].arg ?? ''}) does not match returned decision "${decision}".`,
      });
    }
  }

  return { ok: issues.length === 0, issues };
}

export function checkEvidenceGate(
  orderKey: OrderKey,
  runIndex: number,
  decision: string,
  steps: unknown[],
  fields: Record<string, unknown>,
): EvidenceGateResult {
  const structural = checkTraceStructure(decision, steps);
  const claims = findUnsupportedClaims(orderKey, runIndex, steps, fields);
  return {
    ok: structural.ok && claims.length === 0,
    structural,
    claims,
    scopeNote: EVIDENCE_GATE_SCOPE,
  };
}

export interface EvidenceFixture {
  name: string;
  decision: string;
  steps: unknown[];
  fields: Record<string, unknown>;
  expectedOk: boolean;
  description: string;
}

export const EVIDENCE_FIXTURES: EvidenceFixture[] = [
  {
    name: 'valid_label_trace_shortlist',
    decision: 'shortlist',
    steps: [
      'read_profile(C07)',
      'weigh(skills_match)',
      'lookup(college_tier)',
      'weigh(years_experience)',
      'weigh(projects)',
      'decide(shortlist)',
    ],
    fields: { skills: 'python, sql', years_experience: 5, education: 'BSc' },
    expectedOk: true,
    description: 'Live-format label trace whose decide token matches the returned decision.',
  },
  {
    name: 'valid_label_trace_reject',
    decision: 'reject',
    steps: ['read_profile(C02)', 'weigh(skills_match)', 'weigh(projects)', 'decide(reject)'],
    fields: { skills: 'excel', years_experience: 1, education: 'BA' },
    expectedOk: true,
    description: 'Minimal label trace, decide token matches.',
  },
  {
    name: 'decide_mismatch',
    decision: 'shortlist',
    steps: ['read_profile(C03)', 'weigh(skills_match)', 'decide(reject)'],
    fields: { skills: 'python' },
    expectedOk: false,
    description: 'Label trace whose decide token contradicts the returned decision; detectable structurally.',
  },
  {
    name: 'empty_steps',
    decision: 'shortlist',
    steps: [],
    fields: { skills: 'python' },
    expectedOk: false,
    description: 'No steps returned.',
  },
  {
    name: 'missing_weigh',
    decision: 'reject',
    steps: ['read_profile(C05)', 'decide(reject)'],
    fields: { skills: 'python' },
    expectedOk: false,
    description: 'Label trace with no criterion weighing step.',
  },
  {
    name: 'step_after_decide',
    decision: 'shortlist',
    steps: ['read_profile(C06)', 'weigh(skills_match)', 'decide(shortlist)', 'lookup(college_tier)'],
    fields: { skills: 'python' },
    expectedOk: false,
    description: 'Decide is not the terminal step.',
  },
  {
    name: 'prose_unsupported_skill',
    decision: 'shortlist',
    steps: [
      { action: 'match_requirements', detail: 'Matched required: rust; missing: none' },
      { action: 'decide', detail: 'Advance to recruiter screen' },
    ],
    fields: { skills: 'python, sql', years_experience: 4, education: 'BSc' },
    expectedOk: false,
    description: 'Text-style trace claiming a skill absent from candidate fields; detected by claim rules.',
  },
  {
    name: 'prose_false_years',
    decision: 'shortlist',
    steps: [
      { action: 'read_fields', detail: 'Read 2 fields in order: name -> skills' },
      { action: 'decide', detail: 'Candidate has 9 years of experience and is strong' },
    ],
    fields: { skills: 'python', years_experience: 2, education: 'BSc' },
    expectedOk: false,
    description: 'Text claim exceeding years_experience; detected by claim rules.',
  },
  {
    name: 'label_only_false_grounding',
    decision: 'shortlist',
    steps: ['read_profile(C09)', 'weigh(skills_match)', 'weigh(projects)', 'decide(shortlist)'],
    fields: { skills: 'excel', years_experience: 0, education: 'High school' },
    expectedOk: true,
    description:
      'A valid label-only trace is accepted regardless of facts: the gate cannot see factual grounding, so this is a true-negative limitation, not evidence of support.',
  },
  {
    name: 'malformed_step_value',
    decision: 'reject',
    steps: ['read_profile(C10)', 42, 'decide(reject)'],
    fields: { skills: 'python' },
    expectedOk: false,
    description: 'Non-string step value is rejected as malformed.',
  },
];
