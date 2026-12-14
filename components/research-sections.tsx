'use client';

import { useEffect, useState } from 'react';
import { AssessmentAnswers } from '@/components/assessment-answers';
import { formatCount, pct } from '@/lib/format';
import type { AssessmentResponse } from '@/lib/assessment-service';

function Figure({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="min-w-0">
      <div className="display text-[1.55rem] leading-none tabular">{value}</div>
      <div className="eyebrow mt-1.5">{label}</div>
      {note ? <div className="mt-1 text-[12px] leading-snug muted">{note}</div> : null}
    </div>
  );
}

function num(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

function signed(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits);
  return value > 0 ? `+${fixed}` : fixed;
}

function classLabel(value: 'supported_high' | 'supported_low' | 'unresolved'): string {
  if (value === 'supported_high') return 'supported high';
  if (value === 'supported_low') return 'supported low';
  return 'unresolved';
}

function ClassBadge({ value }: { value: 'supported_high' | 'supported_low' | 'unresolved' }) {
  const cls =
    value === 'supported_high' ? 'badge badge-err' : value === 'supported_low' ? 'badge badge-teal' : 'badge badge-wrap';
  return <span className={cls}>{classLabel(value)}</span>;
}

export function ResearchSections({ studyId }: { studyId: string }) {
  const [data, setData] = useState<AssessmentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/studies/${encodeURIComponent(studyId)}/assessment`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as AssessmentResponse | { error?: string };
        if (!res.ok) throw new Error((body as { error?: string }).error ?? `Assessment request failed (${res.status})`);
        return body as AssessmentResponse;
      })
      .then((body) => setData(body))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Assessment request failed');
      });
    return () => controller.abort();
  }, [studyId]);

  if (error) {
    return (
      <section id="research" className="section-gap">
        <div className="card card-pad text-[13px] text-[var(--err)]" role="alert">
          {error}
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <section id="research" className="section-gap">
        <div className="card card-pad text-[13px] muted">Loading corrected assessment metrics…</div>
      </section>
    );
  }

  const { answers, intervals, sufficiency, atlas, dependence, traces, replication, policies, structuralAudit, review } = data;
  const classCounts = (key: 'classification' | 'simultaneousClassification') => {
    const counts = { supported_high: 0, supported_low: 0, unresolved: 0 };
    for (const row of intervals) counts[row[key]] += 1;
    return counts;
  };
  const single = classCounts('classification');
  const simultaneous = classCounts('simultaneousClassification');
  const flaggedAtlas = atlas.rows.filter(
    (row) => row.reversal || row.discoveryReversal || row.replicationReversal || row.flagHighInstability,
  );
  const fixtureMatched = data.evidenceFixtures.filter((fixture) => fixture.matched).length;

  return (
    <section id="research" className="section-gap space-y-6" aria-labelledby="research-title">
      <div className="card card-pad">
        <div className="eyebrow">Corrected metrics · replication · inference</div>
        <h2 id="research-title" className="display mt-2 text-[1.9rem] leading-tight">
          Research-grade reliability assessment
        </h2>
        <p className="mt-3 max-w-[68ch] text-[14px] leading-relaxed muted">
          These answers follow the corrected definitions on the original discovery sample ({formatCount(answers.supplementary.validRuns.total)}{' '}
          valid runs, {answers.candidatesCount} candidates). Instability is computed on Order A only and averaged over
          candidates; the order effect is the signed shortlist-rate difference B − A. Earlier metrics are kept below as
          clearly labelled v1 supplementary figures.
        </p>
        <div className="mt-5">
          <AssessmentAnswers answers={answers} />
        </div>
        <div className="mt-6">
          <h3 className="display text-[1.25rem] leading-tight">v1 supplementary metrics (not the required answers)</h3>
          <p className="mt-1 max-w-[68ch] text-[12px] muted">
            The v1 framing averaged both field orders together and reported a modal-share order difference. Those numbers
            are preserved for continuity and comparison only.
          </p>
          <div className="stat-band mt-4 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <Figure
              value={num(answers.supplementary.meanModalShare)}
              label="v1 modal-share instability"
              note="Both orders pooled; superseded by Order-A instability."
            />
            <Figure
              value={num(answers.supplementary.combinedOrderInstability)}
              label="Both-orders mean instability"
              note="Averaged across 80 candidate-order cells (Order A + B)."
            />
            <Figure
              value={num(answers.supplementary.meanAbsoluteOrderEffect)}
              label="Mean |B − A|"
              note={`Max ${num(answers.supplementary.maxAbsoluteOrderEffect)}; cancellation ${num(answers.supplementary.cancellation)}.`}
            />
            <Figure
              value={formatCount(answers.supplementary.invalidDecisionRuns)}
              label="Invalid decision runs"
              note={`Order B mean instability ${num(answers.supplementary.meanInstabilityB)}.`}
            />
          </div>
          <p className="mt-4 text-[12px] muted">
            Discovery majority reversals: {answers.supplementary.majorityReversalIds.join(', ') || 'none'} · tied majorities:{' '}
            {answers.supplementary.tiedMajorityIds.join(', ') || 'none'}
          </p>
        </div>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Independent replication</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Replication wave and sample-size sufficiency</h3>
        <p className="mt-2 max-w-[68ch] text-[13px] muted">{replication.note}</p>
        <div className="stat-band mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Figure
            value={`${formatCount(replication.okRequests)} / ${formatCount(replication.requests)}`}
            label="Requests ok"
            note={`Wave ${replication.wave || '—'}; error rate ${pct(replication.errorRate, 2)}.`}
          />
          <Figure value={formatCount(replication.runs)} label="Total runs stored" note="Discovery + replication." />
          <Figure
            value={replication.avgLatencyMs === null ? '—' : `${Math.round(replication.avgLatencyMs)} ms`}
            label="Mean request latency"
            note={`Max ${replication.maxLatencyMs === null ? '—' : `${Math.round(replication.maxLatencyMs)} ms`}.`}
          />
          <Figure
            value={formatCount(replication.cellsWithTwoRequests)}
            label="Cells with 2 requests"
            note="Each candidate-order has discovery + replication requests."
          />
        </div>
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                <th className="py-2 pr-4 font-semibold">Checkpoint</th>
                <th className="py-2 pr-4 font-semibold">Scope</th>
                <th className="py-2 pr-4 text-right font-semibold">Mean Order-A instability</th>
                <th className="py-2 pr-4 text-right font-semibold">≥ 0.20 set</th>
                <th className="py-2 pr-4 text-right font-semibold">Jaccard vs final</th>
                <th className="py-2 font-semibold">Set churn vs final</th>
              </tr>
            </thead>
            <tbody>
              {sufficiency.map((row) => (
                <tr key={row.checkpoint} className="border-b border-[var(--border)] align-top">
                  <td className="tabular py-2 pr-4 whitespace-nowrap">
                    {row.checkpoint} runs/{row.scope === 'pooled_requests' ? 'order' : 'candidate'}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">{row.scope}</td>
                  <td className="tabular py-2 pr-4 text-right">{num(row.meanInstabilityA)}</td>
                  <td className="tabular py-2 pr-4 text-right">{row.thresholdCount}</td>
                  <td className="tabular py-2 pr-4 text-right">{num(row.jaccardVsFinal, 3)}</td>
                  <td className="py-2 text-[12px] muted">
                    {row.addedVsFinal.length || row.droppedVsFinal.length
                      ? `${row.addedVsFinal.length ? `+${row.addedVsFinal.join(' ')}` : ''}${
                          row.addedVsFinal.length && row.droppedVsFinal.length ? ' · ' : ''
                        }${row.droppedVsFinal.length ? `−${row.droppedVsFinal.join(' ')}` : ''}`
                      : 'none'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] muted">
          Checkpoints up to 50 use the discovery sample; the 100-run checkpoint uses both requests per candidate-order.
        </p>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Uncertainty</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Wilson and Bonferroni intervals by candidate</h3>
        <p className="mt-2 max-w-[68ch] text-[13px] muted">
          Each candidate is classified against the 0.20 instability threshold using a 95% Wilson interval on the Order-A
          minority share (single) and a Bonferroni simultaneous interval across {intervals.length} candidates.
          Supported high means the interval lies wholly at or above 0.20; supported low means it lies wholly below 0.20.
        </p>
        <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
          <div>
            <span className="eyebrow">Single 95%:</span>{' '}
            <span className="tabular">
              {single.supported_high} high · {single.supported_low} low · {single.unresolved} unresolved
            </span>
          </div>
          <div>
            <span className="eyebrow">Bonferroni simultaneous:</span>{' '}
            <span className="tabular">
              {simultaneous.supported_high} high · {simultaneous.supported_low} low · {simultaneous.unresolved} unresolved
            </span>
          </div>
        </div>
        <div className="mt-4 max-h-[420px] overflow-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                <th className="py-2 pr-4 font-semibold">Candidate</th>
                <th className="py-2 pr-4 text-right font-semibold">Instability</th>
                <th className="py-2 pr-4 text-right font-semibold">95% instability CI</th>
                <th className="py-2 pr-4 font-semibold">Class (95%)</th>
                <th className="py-2 pr-4 font-semibold">Class (simult.)</th>
                <th className="py-2 text-right font-semibold">Simult. CI</th>
              </tr>
            </thead>
            <tbody>
              {intervals.map((row) => (
                <tr key={row.candidateId} className="border-b border-[var(--border)]">
                  <td className="mono py-2 pr-4">{row.candidateId}</td>
                  <td className="tabular py-2 pr-4 text-right">{num(row.instability)}</td>
                  <td className="tabular py-2 pr-4 text-right">
                    {num(row.lowerInstability)}–{num(row.upperInstability)}
                  </td>
                  <td className="py-2 pr-4">
                    <ClassBadge value={row.classification} />
                  </td>
                  <td className="py-2 pr-4">
                    <ClassBadge value={row.simultaneousClassification} />
                  </td>
                  <td className="tabular py-2 text-right">
                    {num(row.lowerInstabilitySimultaneous)}–{num(row.upperInstabilitySimultaneous)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Order-sensitivity atlas</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Per-candidate order effects and replication</h3>
        <p className="mt-2 max-w-[68ch] text-[13px] muted">
          Rates and differences pool discovery and replication runs; reversal columns compare the majority decision by
          order within each wave. Mean signed B − A is {signed(atlas.meanSigned)} while mean |B − A| is {num(atlas.meanAbsolute)},
          so {num(atlas.cancellation)} of order sensitivity cancels across candidates.
        </p>
        <div className="mt-3 max-h-[460px] overflow-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                <th className="py-2 pr-4 font-semibold">Candidate</th>
                <th className="py-2 pr-4 text-right font-semibold">pA</th>
                <th className="py-2 pr-4 text-right font-semibold">pB</th>
                <th className="py-2 pr-4 text-right font-semibold">B − A</th>
                <th className="py-2 pr-4 text-right font-semibold">|B − A|</th>
                <th className="py-2 pr-4 font-semibold">Reversal (pooled)</th>
                <th className="py-2 pr-4 font-semibold">Discovery</th>
                <th className="py-2 pr-4 font-semibold">Wave 2</th>
                <th className="py-2 font-semibold">Replicated?</th>
              </tr>
            </thead>
            <tbody>
              {flaggedAtlas.map((row) => (
                <tr key={row.candidateId} className="border-b border-[var(--border)]">
                  <td className="mono py-2 pr-4">{row.candidateId}</td>
                  <td className="tabular py-2 pr-4 text-right">{pct(row.pA ?? NaN, 1)}</td>
                  <td className="tabular py-2 pr-4 text-right">{pct(row.pB ?? NaN, 1)}</td>
                  <td className="tabular py-2 pr-4 text-right">{signed(row.signedDiff)}</td>
                  <td className="tabular py-2 pr-4 text-right">{num(row.absDiff)}</td>
                  <td className="py-2 pr-4">{row.reversal ? 'yes' : 'no'}</td>
                  <td className="py-2 pr-4">{row.discoveryReversal === null ? '—' : row.discoveryReversal ? 'yes' : 'no'}</td>
                  <td className="py-2 pr-4">{row.replicationReversal === null ? '—' : row.replicationReversal ? 'yes' : 'no'}</td>
                  <td className="py-2">
                    {row.discoveryReversal === null || row.replicationReversal === null
                      ? '—'
                      : row.discoveryReversal === row.replicationReversal
                        ? 'consistent'
                        : 'not replicated'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] muted">
          Showing {flaggedAtlas.length} flagged rows (reversal, high instability or wave disagreement) of {atlas.rows.length}{' '}
          candidates. A reversal in one wave that does not appear in the other is marked “not replicated”; it is a
          warning about sampling noise, not a confirmed order effect.
        </p>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Measurement integrity</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Request-level dependence, errors and latency</h3>
        <div className="stat-band mt-4 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Figure value={num(dependence.meanDWithin)} label="Mean D within request" note="Dissimilarity between runs in one request." />
          <Figure value={num(dependence.meanDBetween)} label="Mean D between requests" note="Dissimilarity across requests." />
          <Figure value={signed(dependence.meanRhoHat)} label="Mean rho-hat" note={`Median ${num(dependence.medianRhoHat)}.`} />
          <Figure
            value={`${dependence.definedRhoCells} / ${dependence.cellsWithTwoRequests}`}
            label="Cells with defined rho"
            note={`Error rate ${pct(replication.errorRate, 2)}; max latency ${
              replication.maxLatencyMs === null ? '—' : `${Math.round(replication.maxLatencyMs)} ms`
            }.`}
          />
        </div>
        <p className="mt-4 max-w-[68ch] text-[12px] muted">{dependence.note}</p>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Trace-level diagnosis</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">What the stored steps can and cannot show</h3>
        <div className="stat-band mt-4 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Figure
            value={formatCount(traces.runsWithSteps)}
            label="Runs with steps"
            note={`of ${formatCount(traces.totalRuns)} runs.`}
          />
          <Figure
            value={pct(traces.decideMatchesDecisionRate, 1)}
            label="Decide token matches decision"
            note={`${formatCount(traces.decideMismatchCount)} mismatches.`}
          />
          <Figure
            value={pct(traces.lookupCollegeTierRate, 1)}
            label="lookup(college_tier) rate"
            note={`Order A ${pct(traces.lookupCollegeTierRateByOrder.A, 1)} · B ${pct(traces.lookupCollegeTierRateByOrder.B, 1)}.`}
          />
          <Figure
            value={pct(traces.oppositeDecisionPathDiffersRate, 1)}
            label="Opposite-decision paths differ"
            note={`${formatCount(traces.oppositeDecisionComparisons)} paired comparisons.`}
          />
        </div>
        <p className="mt-4 max-w-[68ch] text-[13px] muted">{traces.note}</p>
        <p className="mt-2 text-[12px] muted">
          Schema: {traces.schemaIsLabelOnly ? 'label-only strings' : 'unstructured text'} · action vocabulary:{' '}
          {traces.actionVocabulary.join(', ') || 'none'} · explanatory fields:{' '}
          {traces.explanatoryStepFields.length ? traces.explanatoryStepFields.join(', ') : 'none'}
        </p>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Evidence-gate audit</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Structural trace check, not factual grounding</h3>
        <div className="stat-band mt-4 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Figure value={formatCount(structuralAudit.checked)} label="Runs checked" note="Discovery + replication." />
          <Figure value={formatCount(structuralAudit.passed)} label="Passed structure" note={`${structuralAudit.failed} failed.`} />
          <Figure value={formatCount(structuralAudit.decideMismatch)} label="Decide mismatches" note="Decide token vs returned decision." />
          <Figure
            value={`${fixtureMatched} / ${data.evidenceFixtures.length}`}
            label="Fixtures matched"
            note="Expected vs detected outcomes."
          />
        </div>
        <p className="mt-4 max-w-[72ch] text-[12px] muted">{data.evidenceGateScope}</p>
        {Object.keys(structuralAudit.issueCounts).length > 0 ? (
          <p className="mt-2 text-[12px] muted">
            Issues found:{' '}
            {Object.entries(structuralAudit.issueCounts)
              .map(([code, count]) => `${code} × ${formatCount(count)}`)
              .join(', ')}
          </p>
        ) : null}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                <th className="py-2 pr-4 font-semibold">Fixture</th>
                <th className="py-2 pr-4 font-semibold">Expected</th>
                <th className="py-2 pr-4 font-semibold">Detected</th>
                <th className="py-2 pr-4 font-semibold">Structure</th>
                <th className="py-2 text-right font-semibold">Claim hits</th>
              </tr>
            </thead>
            <tbody>
              {data.evidenceFixtures.map((fixture) => (
                <tr key={fixture.name} className="border-b border-[var(--border)] align-top">
                  <td className="py-2 pr-4">
                    <div className="mono text-[12px]">{fixture.name}</div>
                    <div className="mt-0.5 max-w-[52ch] text-[12px] muted">{fixture.description}</div>
                  </td>
                  <td className="py-2 pr-4">{fixture.expectedOk ? 'pass' : 'fail'}</td>
                  <td className="py-2 pr-4">
                    {fixture.actualOk ? 'pass' : 'fail'} {fixture.matched ? '' : '(mismatch)'}
                  </td>
                  <td className="py-2 pr-4">{fixture.structuralOk ? 'ok' : 'issue'}</td>
                  <td className="tabular py-2 text-right">{fixture.claimsFound}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Guardrail without circularity</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Offline aggregation policy comparison</h3>
        {policies ? (
          <>
            <p className="mt-2 max-w-[68ch] text-[13px] muted">
              Every policy is evaluated offline on the stored discovery runs and scored against the consensus of the
              disjoint replication wave ({policies.referenceSource}). This compares aggregation rules on the same runs; it
              does not make new live requests. Repeat disagreement compares the first and second half of each candidate’s
              stored discovery sample.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                    <th className="py-2 pr-4 font-semibold">Policy</th>
                    <th className="py-2 pr-4 text-right font-semibold">Exec.</th>
                    <th className="py-2 pr-4 text-right font-semibold">Coverage</th>
                    <th className="py-2 pr-4 text-right font-semibold">Abstention</th>
                    <th className="py-2 pr-4 text-right font-semibold">Shortlist (auto)</th>
                    <th className="py-2 pr-4 text-right font-semibold">Reject (auto)</th>
                    <th className="py-2 pr-4 text-right font-semibold">Held-out agreement</th>
                    <th className="py-2 pr-4 text-right font-semibold">Repeat disagreement</th>
                    <th className="py-2 pr-4 text-right font-semibold">Auto→abstain</th>
                    <th className="py-2 pr-4 text-right font-semibold">Total exec.</th>
                    <th className="py-2 text-right font-semibold">Frontier</th>
                  </tr>
                </thead>
                <tbody>
                  {policies.policies.map((policy) => (
                    <tr key={policy.id} className="border-b border-[var(--border)] align-top">
                      <td className="py-2 pr-4">
                        <div className="font-semibold">{policy.label}</div>
                        <div className="mt-0.5 max-w-[38ch] text-[12px] muted">{policy.description}</div>
                      </td>
                      <td className="tabular py-2 pr-4 text-right">{policy.executionsPerCandidate}</td>
                      <td className="tabular py-2 pr-4 text-right">{pct(policy.coverage, 1)}</td>
                      <td className="tabular py-2 pr-4 text-right">{pct(policy.abstentionRate, 1)}</td>
                      <td className="tabular py-2 pr-4 text-right">{pct(policy.shortlistRateAmongAutomated, 1)}</td>
                      <td className="tabular py-2 pr-4 text-right">{pct(policy.rejectRateAmongAutomated, 1)}</td>
                      <td className="tabular py-2 pr-4 text-right">
                        {policy.heldOutReferenceAgreement === null ? '—' : pct(policy.heldOutReferenceAgreement, 1)}
                      </td>
                      <td className="tabular py-2 pr-4 text-right">
                        {policy.repeatDisagreementRate === null ? '—' : pct(policy.repeatDisagreementRate, 1)}
                      </td>
                      <td className="tabular py-2 pr-4 text-right">
                        {policy.automateToAbstentionRate === null ? '—' : pct(policy.automateToAbstentionRate, 1)}
                      </td>
                      <td className="tabular py-2 pr-4 text-right">{formatCount(policy.totalExecutionsConsumed)}</td>
                      <td className="py-2 text-right">
                        <span className={policy.paretoEfficient ? 'badge badge-teal' : 'badge'}>
                          {policy.paretoEfficient ? 'Pareto' : 'Dominated'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--border-strong)] text-[12px] muted">
                    <td className="py-2 pr-4" colSpan={9}>
                      Total executions consumed across both replicate halves, summed across all {policies.policies.length} policies
                      (stored study runs: {formatCount(replication.runs)}).
                    </td>
                    <td className="tabular py-2 text-right font-semibold">
                      {formatCount(policies.policies.reduce((sum, p) => sum + p.totalExecutionsConsumed, 0))}
                    </td>
                    <td className="py-2 text-right">{policies.policies.filter((p) => p.paretoEfficient).length} of {policies.policies.length}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="mt-2 max-w-[76ch] text-[12px] muted">{policies.paretoDimensions}</p>
          </>
        ) : (
          <p className="mt-2 text-[13px] muted">
            Policy comparison needs a replication wave for held-out scoring; none is stored for this study.
          </p>
        )}
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Candidate review · Phase 9</div>
        <h3 className="display mt-2 text-[1.5rem] leading-tight">Reliability review recommendations</h3>
        <p className="mt-2 max-w-[72ch] text-[13px] muted">
          {review.note} Flagged candidates: {review.items.length} of {atlas.rows.length}; recommended action is
          independent review. Material order-effect threshold {review.materialThreshold.toFixed(2)}; minimum valid runs
          per order {review.minValidRunsPerOrder}.
        </p>
        {review.items.length === 0 ? (
          <p className="mt-4 text-[13px] muted">No candidate met any review trigger.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border-strong)] text-[11px] uppercase tracking-[0.06em] muted">
                  <th className="py-2 pr-4 font-semibold">Candidate</th>
                  <th className="py-2 pr-4 font-semibold">Recommended action</th>
                  <th className="py-2 pr-4 font-semibold">On mandatory list</th>
                  <th className="py-2 font-semibold">Reason and exact evidence</th>
                </tr>
              </thead>
              <tbody>
                {review.items.map((item) => (
                  <tr key={item.candidateId} className="border-b border-[var(--border)] align-top">
                    <td className="mono py-2 pr-4">{item.candidateId}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">Independent review</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{item.mandatoryInstabilityList ? 'Yes' : 'No'}</td>
                    <td className="py-2">
                      <ul className="space-y-1">
                        {item.reasons.map((reason) => (
                          <li key={reason.code}>
                            <span className="badge">{reason.label}</span>{' '}
                            <span className="text-[12px] muted">{reason.evidence}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
