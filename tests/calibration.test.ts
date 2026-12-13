import { describe, expect, it } from 'vitest';
import { calibrationResponse } from '@/lib/calibration';
import { buildCalibrationRoster } from '@/lib/calibration-roster';
import { serializeOrdered } from '@/lib/agent-protocol';
import { computeOrderStats } from '@/lib/analysis';

function bodyFor(fields: Record<string, unknown>, keys: string[], runs: number): string {
  return `{"candidate":${serializeOrdered(fields, keys)},"runs":${runs}}`;
}

describe('calibration fixture', () => {
  it('returns the requested number of runs with valid decisions and steps', () => {
    const roster = buildCalibrationRoster();
    const candidate = roster[0];
    const keys = Object.keys(candidate.fields);
    const res = calibrationResponse(bodyFor(candidate.fields, keys, 50));
    expect(res.runs).toHaveLength(50);
    for (const run of res.runs) {
      expect(['shortlist', 'hold', 'reject']).toContain(run.decision);
      expect(run.steps.length).toBeGreaterThanOrEqual(4);
      expect(run.steps[0].action).toBe('read_fields');
      expect(String(run.steps[0].detail)).toContain(keys.join(' -> '));
      expect(run.steps[run.steps.length - 1].action).toBe('decide');
    }
  });

  it('is deterministic for identical requests', () => {
    const roster = buildCalibrationRoster();
    const candidate = roster[3];
    const keys = Object.keys(candidate.fields);
    const a = calibrationResponse(bodyFor(candidate.fields, keys, 20));
    const b = calibrationResponse(bodyFor(candidate.fields, keys, 20));
    expect(a).toEqual(b);
  });

  it('produces a realistic mix: unstable cells, an order flip, and stable cells', () => {
    const roster = buildCalibrationRoster();
    expect(roster).toHaveLength(40);
    let unstableCells = 0;
    let flips = 0;
    let stableCandidates = 0;
    for (const candidate of roster) {
      const keys = Object.keys(candidate.fields);
      const a = calibrationResponse(bodyFor(candidate.fields, keys, 50)).runs.map((r) => r.decision);
      const b = calibrationResponse(bodyFor(candidate.fields, [...keys].reverse(), 50)).runs.map((r) => r.decision);
      const sa = computeOrderStats(a);
      const sb = computeOrderStats(b);
      if (!sa.unanimous) unstableCells += 1;
      if (!sb.unanimous) unstableCells += 1;
      if (sa.modalDecision !== sb.modalDecision) flips += 1;
      if (sa.unanimous && sb.unanimous && sa.modalDecision === sb.modalDecision) stableCandidates += 1;
    }
    expect(unstableCells).toBeGreaterThan(5);
    expect(flips).toBeGreaterThanOrEqual(1);
    expect(stableCandidates).toBeGreaterThan(10);
  });

  it('rejects non-JSON bodies', () => {
    expect(() => calibrationResponse('not json')).toThrow(/JSON/);
  });
});
