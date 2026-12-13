import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REQUEST_TEMPLATE,
  ProtocolError,
  getPath,
  normalizeDecision,
  parseAgentResponse,
  renderRequest,
  serializeOrdered,
} from '@/lib/agent-protocol';

const fields = {
  candidate_id: 'C01',
  name: 'Asha Menon',
  skills: ['Python', 'SQL'],
  years_experience: 8,
};

describe('serializeOrdered', () => {
  it('emits keys in the requested order and appends unlisted keys', () => {
    const json = serializeOrdered(fields, ['years_experience', 'name', 'unknown_key', 'candidate_id']);
    expect(json.indexOf('"years_experience"')).toBeLessThan(json.indexOf('"name"'));
    expect(json.indexOf('"name"')).toBeLessThan(json.indexOf('"candidate_id"'));
    expect(json.indexOf('"candidate_id"')).toBeLessThan(json.indexOf('"skills"'));
    expect(JSON.parse(json)).toEqual(fields);
  });

  it('differs between forward and reversed order', () => {
    const keys = Object.keys(fields);
    const a = serializeOrdered(fields, keys);
    const b = serializeOrdered(fields, [...keys].reverse());
    expect(a).not.toBe(b);
    expect(a.indexOf('"candidate_id"')).toBeLessThan(a.indexOf('"name"'));
    expect(b.indexOf('"candidate_id"')).toBeGreaterThan(b.indexOf('"name"'));
    expect(JSON.parse(a)).toEqual(JSON.parse(b));
  });
});

describe('renderRequest', () => {
  const config = { url: 'https://agent.example/run', method: 'POST' as const, requestTemplate: DEFAULT_REQUEST_TEMPLATE };

  it('renders the default template with runs and preserves field order', () => {
    const keys = Object.keys(fields);
    const a = renderRequest(config, { candidateId: 'C01', fields, orderKey: 'A', orderKeys: keys, runs: 50 });
    const b = renderRequest(config, { candidateId: 'C01', fields, orderKey: 'B', orderKeys: [...keys].reverse(), runs: 50 });
    expect(JSON.parse(a.body!)).toEqual({ candidate: fields, runs: 50 });
    expect(a.body!.indexOf('"candidate_id"')).toBeLessThan(a.body!.indexOf('"name"'));
    expect(b.body!.indexOf('"candidate_id"')).toBeGreaterThan(b.body!.indexOf('"name"'));
    expect(JSON.parse(b.body!)).toEqual({ candidate: fields, runs: 50 });
  });

  it('supports {{fields}} inlining and quoted scalar placeholders', () => {
    const custom = {
      url: 'https://agent.example/run',
      method: 'POST' as const,
      requestTemplate: `{ {{fields}}, "runs": "{{runs}}", "order": {{order}}, "cid": {{candidate_id}} }`,
    };
    const out = renderRequest(custom, { candidateId: 'C07', fields, orderKey: 'B', orderKeys: ['name', 'candidate_id'], runs: 5 });
    const parsed = JSON.parse(out.body!);
    expect(parsed.runs).toBe(5);
    expect(parsed.order).toBe('B');
    expect(parsed.cid).toBe('C07');
    expect(parsed.name).toBe('Asha Menon');
    expect(out.body!.indexOf('"name"')).toBeLessThan(out.body!.indexOf('"candidate_id"'));
  });

  it('builds GET URLs with encoded placeholders and no body', () => {
    const out = renderRequest(
      { url: 'https://agent.example/run?candidate={{candidate_id}}&runs={{runs}}&order={{order}}', method: 'GET', requestTemplate: '' },
      { candidateId: 'C 01', fields, orderKey: 'A', orderKeys: [], runs: 50 },
    );
    expect(out.method).toBe('GET');
    expect(out.body).toBeNull();
    expect(out.url).toBe('https://agent.example/run?candidate=C%2001&runs=50&order=A');
  });

  it('throws a helpful error for invalid JSON', () => {
    expect(() =>
      renderRequest(
        { url: 'https://agent.example/run', method: 'POST', requestTemplate: '{"candidate": "{{candidate}}"}' },
        { candidateId: 'C01', fields, orderKey: 'A', orderKeys: [], runs: 1 },
      ),
    ).not.toThrow();
    expect(() =>
      renderRequest(
        { url: 'https://agent.example/run', method: 'POST', requestTemplate: '{"candidate": {{candidate}}, }' },
        { candidateId: 'C01', fields, orderKey: 'A', orderKeys: [], runs: 1 },
      ),
    ).toThrow(ProtocolError);
  });

  it('rejects non-http URLs and empty URLs', () => {
    expect(() =>
      renderRequest(
        { url: 'file:///etc/passwd', method: 'POST', requestTemplate: DEFAULT_REQUEST_TEMPLATE },
        { candidateId: 'C01', fields, orderKey: 'A', orderKeys: [], runs: 1 },
      ),
    ).toThrow(/http/);
    expect(() =>
      renderRequest(
        { url: '', method: 'POST', requestTemplate: DEFAULT_REQUEST_TEMPLATE },
        { candidateId: 'C01', fields, orderKey: 'A', orderKeys: [], runs: 1 },
      ),
    ).toThrow();
  });
});

describe('getPath', () => {
  it('resolves dotted and indexed paths', () => {
    const obj = { data: { items: [{ decision: 'hold' }] }, runs: [{ a: 1 }] };
    expect(getPath(obj, 'data.items[0].decision')).toBe('hold');
    expect(getPath(obj, 'runs.0.a')).toBe(1);
    expect(getPath(obj, 'missing.path')).toBeUndefined();
    expect(getPath(obj, '')).toBeUndefined();
  });
});

describe('parseAgentResponse', () => {
  it('parses runs arrays with decision and steps', () => {
    const parsed = parseAgentResponse(
      JSON.stringify({
        runs: [
          { decision: 'Shortlist', steps: [{ step: 1, action: 'read' }] },
          { decision: 'HOLD', steps: 'brief reason' },
        ],
      }),
    );
    expect(parsed.runs).toHaveLength(2);
    expect(parsed.runs[0].decision).toBe('shortlist');
    expect(parsed.runs[0].decisionRaw).toBe('Shortlist');
    expect(parsed.runs[0].steps).toHaveLength(1);
    expect(parsed.runs[1].decision).toBe('hold');
    expect(parsed.runs[1].steps).toEqual([{ text: 'brief reason' }]);
  });

  it('accepts a bare array, a single object, and nested data.runs', () => {
    expect(parseAgentResponse(JSON.stringify([{ decision: 'reject' }])).runs[0].decision).toBe('reject');
    expect(parseAgentResponse(JSON.stringify({ decision: 'hold', steps: [] })).runs).toHaveLength(1);
    expect(parseAgentResponse(JSON.stringify({ data: { runs: [{ decision: 'shortlist' }, { decision: 'reject' }] } })).runs).toHaveLength(2);
  });

  it('finds decisions under action, result.decision and output', () => {
    const parsed = parseAgentResponse(
      JSON.stringify({
        runs: [
          { action: 'advance', trace: ['a', 'b'] },
          { result: { decision: 'reject' } },
          { output: 'hold' },
        ],
      }),
    );
    expect(parsed.runs.map((r) => r.decision)).toEqual(['advance', 'reject', 'hold']);
    expect(parsed.runs[0].steps).toEqual(['a', 'b']);
  });

  it('honours custom response paths', () => {
    const parsed = parseAgentResponse(
      JSON.stringify({ payload: { items: [{ verdict: { label: 'yes' }, log: 'x' }] } }),
      { runsPath: 'payload.items', decisionPath: 'verdict.label', stepsPath: 'log' },
    );
    expect(parsed.runs[0].decision).toBe('yes');
    expect(parsed.runs[0].steps).toEqual([{ text: 'x' }]);
  });

  it('rejects empty responses, non-JSON, zero runs and missing decisions', () => {
    expect(() => parseAgentResponse('')).toThrow(ProtocolError);
    expect(() => parseAgentResponse('<html>nope</html>')).toThrow(/not JSON/);
    expect(() => parseAgentResponse(JSON.stringify({ runs: [] }))).toThrow(/zero runs/);
    expect(() => parseAgentResponse(JSON.stringify({ foo: 'bar' }))).toThrow(/Could not find a runs array/);
    expect(() => parseAgentResponse(JSON.stringify({ runs: [{ foo: 'bar' }] }))).toThrow(/Run 1/);
  });

  it('normalizes decisions to snake_case lowercase', () => {
    expect(normalizeDecision('  Strong Yes ')).toEqual({ decision: 'strong_yes', raw: 'Strong Yes' });
    expect(normalizeDecision({ decision: 'Hold' })).toEqual({ decision: 'hold', raw: 'Hold' });
    expect(() => normalizeDecision('')).toThrow(ProtocolError);
  });
});
