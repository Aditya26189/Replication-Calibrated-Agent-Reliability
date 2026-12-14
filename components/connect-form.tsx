'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { TargetRecord } from '@/lib/types';
import { DecisionChip } from '@/components/primitives';
import { formatDateTime, hostOf } from '@/lib/format';

const DEFAULT_TEMPLATE = `{
  "candidate": {{candidate}},
  "runs": {{runs}}
}`;

const TEMPLATE_PRESETS = [
  { label: 'Candidate object + runs', template: DEFAULT_TEMPLATE },
  {
    label: 'Flat fields + runs',
    template: `{
  {{fields}},
  "runs": {{runs}}
}`,
  },
  {
    label: 'Candidate id + runs',
    template: `{
  "candidate_id": {{candidate_id}},
  "runs": {{runs}}
}`,
  },
];

const STAGE_HINTS: Record<string, string> = {
  template:
    'The request template did not render to valid JSON. Check commas and make sure {{candidate}}, {{fields}} and {{runs}} are not wrapped in quotes.',
  fetch:
    'The server could not reach the address. Check the full URL from the task page, including its path and any token, and whether the target accepts server-side calls.',
  http: 'The target answered with an error status. Check the path, query token and HTTP method.',
  parse:
    'The target answered, but the response did not match the expected shape. Fill in the runs / decision / steps paths, or use the raw preview to adjust the mapping.',
};

interface TestResponse {
  ok: boolean;
  stage: string;
  error?: string;
  httpStatus?: number | null;
  latencyMs?: number;
  candidateId?: string;
  runsRequested?: number;
  runsReturned?: number;
  request?: { url: string; method: string; body: string | null } | null;
  decisions?: string[];
  samples?: Array<{ decision: string; stepsCount: number; stepsPreview: string }>;
  rawPreview?: string;
}

interface ConnectFormProps {
  initialLive: TargetRecord | null;
  fieldNames: string[];
  firstCandidateId: string | null;
  firstCandidateLabel: string | null;
}

export function ConnectForm({ initialLive, fieldNames, firstCandidateId, firstCandidateLabel }: ConnectFormProps) {
  const router = useRouter();
  const defaultOrderA = useMemo(() => fieldNames.join(', '), [fieldNames]);
  const defaultOrderB = useMemo(() => [...fieldNames].reverse().join(', '), [fieldNames]);

  const [saved, setSaved] = useState<TargetRecord | null>(initialLive);
  const [name, setName] = useState(initialLive?.name ?? 'HyperQuark toy shortlisting agent');
  const [url, setUrl] = useState(initialLive?.url ?? '');
  const [method, setMethod] = useState<'GET' | 'POST'>(initialLive?.method ?? 'POST');
  const [requestTemplate, setRequestTemplate] = useState(initialLive?.requestTemplate ?? DEFAULT_TEMPLATE);
  const [runsPath, setRunsPath] = useState(initialLive?.responseConfig?.runsPath ?? '');
  const [decisionPath, setDecisionPath] = useState(initialLive?.responseConfig?.decisionPath ?? '');
  const [stepsPath, setStepsPath] = useState(initialLive?.responseConfig?.stepsPath ?? '');
  const [orderA, setOrderA] = useState(
    initialLive?.orders?.A?.length ? initialLive.orders.A.join(', ') : defaultOrderA,
  );
  const [orderB, setOrderB] = useState(
    initialLive?.orders?.B?.length ? initialLive.orders.B.join(', ') : defaultOrderB,
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResponse | null>(null);

  const buildPayload = () => ({
    kind: 'live' as const,
    name: name.trim() || 'HyperQuark toy shortlisting agent',
    url: url.trim(),
    method,
    requestTemplate,
    responseConfig: {
      runsPath: runsPath.trim(),
      decisionPath: decisionPath.trim(),
      stepsPath: stepsPath.trim(),
    },
    orders: {
      A: orderA.split(',').map((s) => s.trim()).filter(Boolean),
      B: orderB.split(',').map((s) => s.trim()).filter(Boolean),
    },
  });

  const resetOrdersFromRoster = () => {
    setOrderA(defaultOrderA);
    setOrderB(defaultOrderB);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaveError(null);
    setSaveOk(null);
    if (!url.trim()) {
      setSaveError('Paste the private agent address first.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/targets', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Save failed (${res.status})`);
      setSaved(data.target as TargetRecord);
      setSaveOk(`Target saved at ${formatDateTime((data.target as TargetRecord).updatedAt)}. You can run a live study now.`);
      window.dispatchEvent(new Event('reliability:targets-changed'));
      router.refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save target');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTestResult(null);
    if (!url.trim()) {
      setTestResult({ ok: false, stage: 'template', error: 'Paste the private agent address first.' });
      return;
    }
    setTesting(true);
    try {
      const res = await fetch('/api/targets/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          target: buildPayload(),
          candidateId: firstCandidateId ?? undefined,
          runs: 2,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestResult({ ok: false, stage: 'request', error: data.error ?? `Test request failed (${res.status})` });
      } else {
        setTestResult(data as TestResponse);
      }
    } catch (err) {
      setTestResult({
        ok: false,
        stage: 'fetch',
        error: err instanceof Error ? err.message : 'Could not reach the app server',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="notice notice-info">
        {saved ? (
          <>
            <strong>Live target saved:</strong> {saved.name} · {hostOf(saved.url)}{' '}
            <span className="muted">· updated {formatDateTime(saved.updatedAt)}</span>
          </>
        ) : (
          <>
            <strong>No live agent connected yet.</strong> The address from the task page has not been saved. The
            calibration fixture still works for pipeline checks.
          </>
        )}
      </div>

      <form className="card card-pad field-stack" onSubmit={handleSave} noValidate>
        <section>
          <div className="eyebrow">Step 1</div>
          <h2 className="display mt-1.5 text-[1.6rem] leading-tight">Endpoint</h2>
          <div className="field-grid mt-5">
            <div>
              <label className="field-label" htmlFor="target-name">
                Name
              </label>
              <input
                id="target-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                autoComplete="off"
              />
            </div>
            <div className="field-grid-2">
              <div>
                <label className="field-label" htmlFor="target-url">
                  Private web address
                </label>
                <input
                  id="target-url"
                  className="input input-mono"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://…"
                  spellCheck={false}
                  autoComplete="off"
                  inputMode="url"
                />
                <p className="field-help">
                  Copy the full address shown when the task started, including any path or query token. It is stored in
                  SQLite and called only from the server.
                </p>
              </div>
              <div>
                <label className="field-label" htmlFor="target-method">
                  HTTP method
                </label>
                <select
                  id="target-method"
                  className="select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value === 'GET' ? 'GET' : 'POST')}
                >
                  <option value="POST">POST — JSON body</option>
                  <option value="GET">GET — placeholders in the URL</option>
                </select>
                <p className="field-help">
                  Use GET only if the target takes parameters in the URL; placeholders are URL-encoded.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-line pt-6">
          <div className="eyebrow">Step 2</div>
          <h2 className="display mt-1.5 text-[1.6rem] leading-tight">Request template</h2>
          <p className="field-help mt-2 mb-3">
            JSON sent to the target. Placeholders: <code className="mono">{'{{candidate}}'}</code> ordered candidate
            object, <code className="mono">{'{{fields}}'}</code> the same fields inlined,{' '}
            <code className="mono">{'{{candidate_id}}'}</code>, <code className="mono">{'{{runs}}'}</code> and{' '}
            <code className="mono">{'{{order}}'}</code>.
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="chip-btn"
                onClick={() => setRequestTemplate(preset.template)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="request-template">
            Request template
          </label>
          <textarea
            id="request-template"
            className="textarea"
            value={requestTemplate}
            onChange={(e) => setRequestTemplate(e.target.value)}
            spellCheck={false}
            rows={8}
          />
          <p className="field-help">
            The candidate object is serialised key by key so field order is preserved. A template that does not render
            to valid JSON fails before any call is made.
          </p>
        </section>

        <section className="border-t border-line pt-6">
          <div className="eyebrow">Step 3</div>
          <h2 className="display mt-1.5 text-[1.6rem] leading-tight">Response mapping</h2>
          <p className="field-help mt-2 mb-4">
            Leave blank to auto-detect: an array, <code className="mono">runs[]</code>,{' '}
            <code className="mono">results[]</code>, or a single run object; decision under{' '}
            <code className="mono">decision</code>, <code className="mono">action</code>,{' '}
            <code className="mono">verdict</code> or <code className="mono">result.decision</code>; steps under{' '}
            <code className="mono">steps</code>, <code className="mono">trace</code> or{' '}
            <code className="mono">actions</code>. Set a path only when auto-detection misses.
          </p>
          <div className="field-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <div>
              <label className="field-label" htmlFor="runs-path">
                Runs path
              </label>
              <input
                id="runs-path"
                className="input input-mono"
                value={runsPath}
                onChange={(e) => setRunsPath(e.target.value)}
                placeholder="auto"
                spellCheck={false}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="decision-path">
                Decision path
              </label>
              <input
                id="decision-path"
                className="input input-mono"
                value={decisionPath}
                onChange={(e) => setDecisionPath(e.target.value)}
                placeholder="auto"
                spellCheck={false}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="steps-path">
                Steps path
              </label>
              <input
                id="steps-path"
                className="input input-mono"
                value={stepsPath}
                onChange={(e) => setStepsPath(e.target.value)}
                placeholder="auto"
                spellCheck={false}
              />
            </div>
          </div>
        </section>

        <section className="border-t border-line pt-6">
          <div className="eyebrow">Step 4</div>
          <h2 className="display mt-1.5 text-[1.6rem] leading-tight">The two field orders</h2>
          <p className="field-help mt-2 mb-4">
            The same candidate fields are sent in two key sequences. Order A is the stored sequence; Order B is its
            reverse. Comparing them shows whether field order changes the agent’s mind. Field names are separated by
            commas.
          </p>
          <div className="field-grid">
            <div>
              <label className="field-label" htmlFor="order-a">
                Order A — stored sequence
              </label>
              <input
                id="order-a"
                className="input input-mono"
                value={orderA}
                onChange={(e) => setOrderA(e.target.value)}
                spellCheck={false}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="order-b">
                Order B — reversed sequence
              </label>
              <input
                id="order-b"
                className="input input-mono"
                value={orderB}
                onChange={(e) => setOrderB(e.target.value)}
                spellCheck={false}
              />
            </div>
          </div>
          <div className="mt-3">
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetOrdersFromRoster} disabled={!fieldNames.length}>
              Reset to roster field order and its reverse
            </button>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save live target'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleTest} disabled={testing}>
            {testing ? 'Testing…' : `Test on ${firstCandidateLabel ?? 'first candidate'} (runs=2)`}
          </button>
          {saveOk ? (
            <span className="notice notice-ok" role="status">
              <strong>Saved.</strong> {saveOk} <Link className="link" href="/run">Run a live study →</Link>
            </span>
          ) : null}
        </div>
        {saveError ? (
          <div className="notice notice-err" role="alert">
            <strong>Not saved.</strong> {saveError}
          </div>
        ) : null}
      </form>

      {testing ? (
        <div className="card card-pad" aria-busy="true">
          <div className="skeleton h-4 w-40" />
          <div className="skeleton mt-3 h-5 w-72 max-w-full" />
          <div className="skeleton mt-4 h-24 w-full" />
          <p className="mt-3 text-[13px] muted">Calling the target once with runs=2 and parsing the response…</p>
        </div>
      ) : null}

      {testResult ? (
        <div className="card card-pad" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="eyebrow">Connection test · {firstCandidateLabel ?? 'candidate'}</div>
            {testResult.ok ? (
              <span className="badge badge-teal">Parsed</span>
            ) : (
              <span className="badge badge-err">Failed at {testResult.stage}</span>
            )}
          </div>

          {testResult.ok ? (
            <>
              <div className="notice notice-ok mt-3">
                <strong>Connected.</strong> Parsed {testResult.runsReturned} of {testResult.runsRequested} runs in{' '}
                {testResult.latencyMs} ms (HTTP {testResult.httpStatus ?? '—'}).
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                {(testResult.decisions ?? []).map((decision, index) => (
                  <DecisionChip key={`${decision}-${index}`} decision={decision} />
                ))}
              </div>
              <p className="field-help mt-2">
                Two runs should agree if the agent is stable on this candidate — if they differ, you are already seeing
                the noise this study measures.
              </p>
            </>
          ) : (
            <div className="notice notice-err mt-3">
              <strong>Not parsed.</strong> {testResult.error}
            </div>
          )}

          {!testResult.ok && STAGE_HINTS[testResult.stage] ? (
            <p className="field-help mt-2">{STAGE_HINTS[testResult.stage]}</p>
          ) : null}

          {testResult.request ? (
            <details className="disclosure mt-4" open>
              <summary>What was sent</summary>
              <div className="pb-2">
                <div className="mono mb-2 break-all text-[11px] muted">
                  {testResult.request.method} {testResult.request.url}
                </div>
                {testResult.request.body ? (
                  <pre className="code-block">{testResult.request.body}</pre>
                ) : (
                  <p className="text-[13px] muted">No request body (GET).</p>
                )}
              </div>
            </details>
          ) : null}

          {testResult.ok && testResult.samples?.[0] ? (
            <details className="disclosure" open>
              <summary>
                First returned run · {testResult.samples[0].decision} ({testResult.samples[0].stepsCount} steps)
              </summary>
              <pre className="code-block">{testResult.samples[0].stepsPreview}</pre>
            </details>
          ) : null}

          {!testResult.ok && testResult.rawPreview ? (
            <details className="disclosure" open>
              <summary>Raw response preview</summary>
              <pre className="code-block">{testResult.rawPreview}</pre>
            </details>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card card-pad">
          <div className="eyebrow">Why two orders</div>
          <h3 className="display mt-1.5 text-[1.4rem] leading-tight">Same facts, different sequence</h3>
          <p className="mt-2 text-[13px] leading-relaxed muted">
            A hiring agent should reach the same conclusion whichever order a candidate’s fields arrive in. Sending the
            identical profile twice — once in stored key order, once reversed — turns position bias into a number: the
            share of candidates whose leading decision flips. No content changes between the two calls.
          </p>
        </div>
        <div className="card card-pad">
          <div className="eyebrow">No URL yet?</div>
          <h3 className="display mt-1.5 text-[1.4rem] leading-tight">Verify the instrument first</h3>
          <p className="mt-2 text-[13px] leading-relaxed muted">
            The calibration fixture is a local synthetic target with known instability near the threshold. It exercises
            every step — batching, parsing, storage, metrics — without pretending to be the HyperQuark agent.
          </p>
          <div className="mt-4">
            <Link href="/run?target=calibration" className="btn btn-secondary btn-sm">
              Run a calibration study
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
