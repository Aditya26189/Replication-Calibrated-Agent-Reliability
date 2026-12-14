'use client';

import { useState } from 'react';
import type {
  CandidateForensics,
  MinimalReproducer,
  OrderForensics,
  StepDiffKind,
  StepSequenceDiff,
  UnstableRunDiff,
} from '@/lib/types';
import { formatDecision } from '@/lib/analysis';
import { DecisionChip } from '@/components/primitives';

const DIFF_BADGE: Record<StepDiffKind, { label: string; className: string }> = {
  same: { label: 'same', className: 'badge' },
  changed: { label: 'detail changed', className: 'badge badge-warn' },
  missing: { label: 'missing', className: 'badge badge-err' },
  extra: { label: 'extra', className: 'badge badge-accent' },
};

function runLabel(runIndex: number): string {
  return `#${String(runIndex + 1).padStart(2, '0')}`;
}

function divergenceSummary(diff: StepSequenceDiff, leftName: string, rightName: string): string {
  if (diff.identicalPath && diff.identicalDetails) {
    return `Step paths and details match between ${leftName} and ${rightName}.`;
  }
  if (diff.identicalPath) {
    return `Same step path; details first differ at aligned step ${(diff.firstDivergenceIndex ?? 0) + 1}.`;
  }
  const op = diff.ops[diff.firstPathDivergenceIndex ?? 0];
  const detail =
    op.kind === 'missing'
      ? `"${op.leftAction}" is present in ${leftName} but missing from ${rightName}`
      : `"${op.rightAction}" appears in ${rightName} but not in ${leftName}`;
  return `Step path diverges at aligned step ${(diff.firstPathDivergenceIndex ?? 0) + 1}: ${detail}.`;
}

function StepDiffView({
  diff,
  leftLabel,
  rightLabel,
}: {
  diff: StepSequenceDiff;
  leftLabel: string;
  rightLabel: string;
}) {
  return (
    <div>
      <p className="text-[13px] leading-relaxed muted">{divergenceSummary(diff, leftLabel, rightLabel)}</p>
      <p className="mt-1 text-[11px] leading-relaxed muted">
        Markers: same · detail changed · missing (in {leftLabel} only) · extra (in {rightLabel} only)
      </p>
      <ol className="mt-2">
        {diff.ops.map((op, index) => {
          const meta = DIFF_BADGE[op.kind];
          return (
            <li key={index} className="border-b border-line py-2 last:border-b-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={meta.className}>{meta.label}</span>
                <span className="mono text-[11px] muted">
                  {op.leftIndex !== null ? `L${op.leftIndex + 1}` : 'L—'} →{' '}
                  {op.rightIndex !== null ? `R${op.rightIndex + 1}` : 'R—'}
                </span>
                <span className="mono text-[12px] font-semibold">
                  {op.leftAction ?? '—'}
                  {op.rightAction && op.rightAction !== op.leftAction ? ` → ${op.rightAction}` : ''}
                </span>
              </div>
              {op.kind === 'changed' ? (
                <div className="mt-1.5 space-y-1 text-[13px] leading-relaxed">
                  <div>
                    <span className="mono mr-1.5 text-[11px] muted">L</span>
                    <span className="muted">{op.leftDetail}</span>
                  </div>
                  <div>
                    <span className="mono mr-1.5 text-[11px] muted">R</span>
                    <span>{op.rightDetail}</span>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-[13px] leading-relaxed muted">{op.leftDetail ?? op.rightDetail}</p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function OrderSummaryCard({ order }: { order: OrderForensics }) {
  return (
    <div className="rounded-[var(--corner-md)] border border-line p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="eyebrow">Order {order.orderKey}</span>
        <span className="mono text-[11px] muted">
          {order.runCount} runs · baseline {order.baselineRunIndex !== null ? runLabel(order.baselineRunIndex) : '—'}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {order.baselineDecision ? (
          <span className="badge">baseline {formatDecision(order.baselineDecision)}</span>
        ) : null}
        <span className={order.unstableRunCount > 0 ? 'badge badge-warn' : 'badge badge-teal'}>
          {order.unstableRunCount} unstable {order.unstableRunCount === 1 ? 'run' : 'runs'}
        </span>
        <span className="badge">{order.distinctDecisions} distinct decisions</span>
      </div>
      <div className="mt-3 space-y-1.5">
        {order.signatures.slice(0, 4).map((signature, index) => (
          <div key={index} className="flex flex-wrap items-baseline gap-x-1.5 text-[12px] leading-relaxed">
            <span className="mono font-semibold">{signature.count}×</span>
            <span className="mono muted">{signature.path.join(' → ') || '(no steps)'}</span>
            <span className="muted">
              (
              {Object.entries(signature.decisions)
                .map(([decision, count]) => `${formatDecision(decision)} ${count}`)
                .join(', ')}
              )
            </span>
          </div>
        ))}
        {order.signatures.length > 4 ? (
          <div className="text-[12px] muted">+{order.signatures.length - 4} more step paths</div>
        ) : null}
      </div>
      <div className="mt-3 text-[13px] muted">
        Decision-divergent runs:{' '}
        <span className="font-semibold text-ink">{order.decisionDivergentCount}</span> · path-divergent runs:{' '}
        <span className="font-semibold text-ink">{order.pathDivergentCount}</span>
      </div>
    </div>
  );
}

function UnstableRunDisclosure({
  order,
  item,
}: {
  order: OrderForensics;
  item: UnstableRunDiff;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="disclosure border-b border-line px-3 last:border-b-0" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="mono text-[12px] muted">{runLabel(item.runIndex)}</span>
        <DecisionChip decision={item.decision} />
        <span className="ml-auto flex flex-wrap justify-end gap-1">
          {item.decisionDivergent ? <span className="badge badge-warn">decision differs</span> : null}
          {item.pathDivergent ? <span className="badge badge-accent">path differs</span> : null}
        </span>
      </summary>
      {open ? (
        <div className="pb-3 pl-2">
          <StepDiffView
            diff={item.diff}
            leftLabel={`baseline ${runLabel(order.baselineRunIndex ?? 0)} (${formatDecision(order.baselineDecision ?? '')})`}
            rightLabel={`run ${runLabel(item.runIndex)} (${formatDecision(item.decision)})`}
          />
        </div>
      ) : null}
    </details>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
      {copied ? 'Copied' : 'Copy JSON'}
    </button>
  );
}

function ReproducerCard({ reproducer }: { reproducer: MinimalReproducer | null }) {
  if (!reproducer) {
    return (
      <div className="card card-pad">
        <div className="eyebrow">Minimal reproducer</div>
        <p className="mt-2 text-[14px] leading-relaxed muted">
          No instability to reproduce: every stored run returned the same decision and followed the same step path in
          both field orders.
        </p>
      </div>
    );
  }
  const kindLabel =
    reproducer.kind === 'within_order'
      ? 'Same order, different outcomes'
      : reproducer.kind === 'order_flip'
        ? 'Field order flips the decision'
        : 'Within-order variance plus an order flip';
  return (
    <div className="card card-pad">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="eyebrow">Minimal reproducer</div>
        <span className="badge badge-warn badge-wrap">{kindLabel}</span>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed muted">
        Smallest stored request recipe: {reproducer.runsPerCall} run{reproducer.runsPerCall === 1 ? '' : 's'} per call,
        order{reproducer.orders.length === 1 ? '' : 's'} {reproducer.orders.join(' and ')}.
      </p>
      <ul className="mt-2 space-y-1 text-[13px] leading-relaxed">
        {reproducer.notes.map((note, index) => (
          <li key={index} className="muted">
            {note}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <div className="eyebrow">Observed contrast</div>
        <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed">
          {reproducer.contrast.map((entry, index) => (
            <li key={index}>
              <span className="mono text-[12px]">Order {entry.orderKey} · run {runLabel(entry.runIndex)}</span>{' '}
              <DecisionChip decision={entry.decision} />{' '}
              <span className="mono text-[11px] muted">{entry.path.join(' → ') || '(no steps)'}</span>
            </li>
          ))}
        </ul>
      </div>
      {reproducer.calls.map((call) => {
        const json = JSON.stringify(call.body, null, 2);
        return (
          <div key={call.orderKey} className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="mono text-[11px] uppercase tracking-[0.06em] muted">
                Order {call.orderKey} · runs={call.runs} · key order {call.orderKey}
              </span>
              <CopyButton text={json} />
            </div>
            <pre className="code-block mt-1.5 overflow-x-auto text-[12px]">{json}</pre>
          </div>
        );
      })}
    </div>
  );
}

export function StepForensics({ forensics }: { forensics: CandidateForensics }) {
  const orders: OrderForensics[] = [forensics.orderA, forensics.orderB];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {orders.map((order) => (
          <OrderSummaryCard key={order.orderKey} order={order} />
        ))}
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Order A vs Order B · step-level diff</div>
        {forensics.orderDiff && forensics.orderDiffPair ? (
          <>
            <p className="mt-2 text-[13px] leading-relaxed muted">
              Comparing representative runs: Order A {runLabel(forensics.orderDiffPair.A.runIndex)} (
              {formatDecision(forensics.orderDiffPair.A.decision)}) against Order B{' '}
              {runLabel(forensics.orderDiffPair.B.runIndex)} ({formatDecision(forensics.orderDiffPair.B.decision)}).
            </p>
            <div className="mt-3">
              <StepDiffView diff={forensics.orderDiff} leftLabel="Order A" rightLabel="Order B" />
            </div>
          </>
        ) : (
          <p className="mt-2 text-[14px] muted">Both orders need at least one stored run to diff their steps.</p>
        )}
      </div>

      <div className="card card-pad">
        <div className="eyebrow">Unstable runs · baseline vs divergent run</div>
        {orders.map((order) => (
          <div key={order.orderKey} className="mt-4 first:mt-2">
            <div className="mb-1 text-[13px] font-semibold">
              Order {order.orderKey}{' '}
              <span className="mono text-[12px] font-normal muted">
                ({order.unstableRunCount} unstable of {order.runCount} runs)
              </span>
            </div>
            {order.unstableRunCount === 0 ? (
              <p className="text-[13px] muted">
                Every run returned the same decision and followed the same step path as the baseline.
              </p>
            ) : (
              <div className="rounded-[var(--corner-sm)] border border-line">
                {order.unstableRuns.map((item) => (
                  <UnstableRunDisclosure key={item.runIndex} order={order} item={item} />
                ))}
              </div>
            )}
            {order.omittedUnstableCount > 0 ? (
              <p className="mt-1.5 text-[12px] muted">
                Showing first {order.unstableRuns.length} of {order.unstableRunCount} unstable runs.
              </p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="card card-pad">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="eyebrow">Unsupported claims · checked against candidate fields</div>
          <span className="mono text-[11px] muted">
            {forensics.claimsCheckedSteps} steps across {forensics.claimsCheckedRuns} runs
          </span>
        </div>
        {forensics.claimsTotal === 0 ? (
          <p className="mt-2 text-[14px] leading-relaxed muted">
            No step contradicts the stored candidate fields: field reads, matched and missing skills, years of
            experience and education claims all agree with the record.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[13px] leading-relaxed muted">
              {forensics.claimsTotal} step claim{forensics.claimsTotal === 1 ? '' : 's'} could not be supported by the
              candidate record.
            </p>
            <ul className="mt-2 space-y-2">
              {forensics.claims.map((claim, index) => (
                <li key={index} className="rounded-[var(--corner-sm)] border border-line p-3 text-[13px] leading-relaxed">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="badge badge-err">{claim.field}</span>
                    <span className="mono text-[11px] muted">
                      Order {claim.orderKey} · run {runLabel(claim.runIndex)} · step {claim.stepIndex + 1} ·{' '}
                      {claim.action}
                    </span>
                  </div>
                  <p className="mt-1.5">
                    <span className="font-semibold text-ink">Claim:</span> {claim.claim}
                  </p>
                  <p className="mt-0.5 muted">{claim.reason}</p>
                  <p className="mt-0.5 muted">Stored value: {claim.expected}</p>
                </li>
              ))}
            </ul>
            {forensics.claimsTotal > forensics.claims.length ? (
              <p className="mt-2 text-[12px] muted">
                Showing first {forensics.claims.length} of {forensics.claimsTotal} flagged claims.
              </p>
            ) : null}
          </>
        )}
      </div>

      <ReproducerCard reproducer={forensics.reproducer} />
    </div>
  );
}
