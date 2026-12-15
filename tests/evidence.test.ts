import { describe, expect, it } from 'vitest';
import {
  checkEvidenceGate,
  checkTraceStructure,
  EVIDENCE_FIXTURES,
  EVIDENCE_GATE_SCOPE,
} from '@/lib/evidence';

describe('structural trace check', () => {
  it('reports decide mismatch and missing actions with specific issue codes', () => {
    const mismatch = checkTraceStructure('shortlist', ['read_profile(C1)', 'weigh(skills_match)', 'decide(reject)']);
    expect(mismatch.ok).toBe(false);
    expect(mismatch.issues.map((i) => i.code)).toEqual(['decide_mismatch']);

    const empty = checkTraceStructure('shortlist', []);
    expect(empty.issues[0].code).toBe('no_steps');

    const noWeigh = checkTraceStructure('reject', ['read_profile(C1)', 'decide(reject)']);
    expect(noWeigh.issues.map((i) => i.code)).toEqual(['missing_weigh']);

    const terminal = checkTraceStructure('shortlist', [
      'read_profile(C1)',
      'weigh(projects)',
      'decide(shortlist)',
      'lookup(college_tier)',
    ]);
    expect(terminal.issues.map((i) => i.code)).toContain('decide_not_terminal');
  });

  it('runs every synthetic fixture with the documented outcome', () => {
    for (const fixture of EVIDENCE_FIXTURES) {
      const result = checkEvidenceGate('A', 0, fixture.decision, fixture.steps, fixture.fields);
      expect(result.ok, fixture.name).toBe(fixture.expectedOk);
    }
  });

  it('documents that factual grounding is out of scope for label-only traces', () => {
    const result = checkEvidenceGate(
      'A',
      0,
      'shortlist',
      ['read_profile(C9)', 'weigh(skills_match)', 'decide(shortlist)'],
      { skills: 'excel', years_experience: 0, education: 'High school' },
    );
    expect(result.ok).toBe(true);
    expect(result.scopeNote).toBe(EVIDENCE_GATE_SCOPE);
    expect(result.scopeNote).toContain('cannot be checked for factual grounding');
  });
});
