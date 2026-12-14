import { NextResponse } from 'next/server';
import { listCandidates, listTargets } from '@/lib/db';
import {
  DEFAULT_REQUEST_TEMPLATE,
  parseAgentResponse,
  renderRequest,
  safeJsonPreview,
  ProtocolError,
} from '@/lib/agent-protocol';
import { calibrationRaw } from '@/lib/calibration';
import { resolveOrders } from '@/lib/roster';
import { targetTestSchema, firstIssue } from '@/lib/validation';

export const runtime = 'nodejs';

const TEST_TIMEOUT_MS = 45_000;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON' }, { status: 400 });
  }
  const parsed = targetTestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });

  const { target, runs } = parsed.data;
  const candidates = listCandidates();
  if (candidates.length === 0) return NextResponse.json({ error: 'The roster is empty' }, { status: 400 });
  const candidate = candidates.find((c) => c.id === parsed.data.candidateId) ?? candidates[0];
  const orders = resolveOrders(target.orders, candidate.fields);
  const template = target.requestTemplate?.trim() ? target.requestTemplate : DEFAULT_REQUEST_TEMPLATE;
  const isCalibration = target.url.trim() === 'internal://calibration' || target.url.trim() === 'calibration://fixture';

  let rendered;
  try {
    rendered = renderRequest(
      {
        url: isCalibration ? 'https://calibration.invalid/run' : target.url,
        method: target.method,
        requestTemplate: template,
      },
      {
        candidateId: candidate.id,
        fields: candidate.fields,
        orderKey: 'A',
        orderKeys: orders.A,
        runs,
      },
    );
  } catch (err) {
    return NextResponse.json({
      ok: false,
      stage: 'template',
      error: err instanceof Error ? err.message : String(err),
      request: null,
    });
  }

  const requestShape = { url: rendered.url, method: rendered.method, body: rendered.body };
  const started = Date.now();
  let raw = '';
  let httpStatus: number | null = null;

  try {
    if (isCalibration) {
      raw = calibrationRaw(rendered.body ?? '{}');
      httpStatus = 200;
    } else {
      let response: Response;
      try {
        response = await fetch(rendered.url, {
          method: rendered.method,
          headers: {
            accept: 'application/json',
            ...(rendered.body !== null ? { 'content-type': 'application/json' } : {}),
          },
          body: rendered.body ?? undefined,
          signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
          cache: 'no-store',
        });
      } catch (err) {
        const e = err as Error & { cause?: { code?: string; message?: string } };
        const cause = e.cause?.code || e.cause?.message;
        return NextResponse.json({
          ok: false,
          stage: 'fetch',
          error:
            e.name === 'TimeoutError'
              ? `Target did not respond within ${Math.round(TEST_TIMEOUT_MS / 1000)}s`
              : `Could not reach target${cause ? ` (${cause})` : ''}: ${e.message}`,
          request: requestShape,
        });
      }
      httpStatus = response.status;
      raw = await response.text();
      if (!response.ok) {
        return NextResponse.json({
          ok: false,
          stage: 'http',
          httpStatus,
          error: `Target returned HTTP ${response.status}: ${raw.slice(0, 300).replace(/\s+/g, ' ')}`,
          request: requestShape,
          rawPreview: safeJsonPreview(raw, 800),
        });
      }
    }
  } catch (err) {
    return NextResponse.json({
      ok: false,
      stage: 'fetch',
      httpStatus,
      error: err instanceof Error ? err.message : String(err),
      request: requestShape,
    });
  }

  const latencyMs = Date.now() - started;
  let parsedRuns;
  try {
    parsedRuns = parseAgentResponse(raw, target.responseConfig).runs;
  } catch (err) {
    return NextResponse.json({
      ok: false,
      stage: 'parse',
      httpStatus,
      latencyMs,
      error: err instanceof ProtocolError ? err.message : String(err),
      request: requestShape,
      rawPreview: safeJsonPreview(raw, 1200),
    });
  }

  return NextResponse.json({
    ok: true,
    stage: 'parsed',
    latencyMs,
    httpStatus,
    candidateId: candidate.id,
    runsRequested: runs,
    runsReturned: parsedRuns.length,
    request: requestShape,
    decisions: parsedRuns.map((r) => r.decision),
    samples: parsedRuns.map((r) => ({
      decision: r.decision,
      stepsCount: r.steps.length,
      stepsPreview: safeJsonPreview(r.steps, 700),
    })),
    rawPreview: safeJsonPreview(raw, 1200),
  });
}
