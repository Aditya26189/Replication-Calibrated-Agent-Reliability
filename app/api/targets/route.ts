import { NextResponse } from 'next/server';
import { listCandidates, listTargets, upsertTarget, getTarget } from '@/lib/db';
import { DEFAULT_REQUEST_TEMPLATE, DEFAULT_RESPONSE_CONFIG, assertHttpUrl, ProtocolError } from '@/lib/agent-protocol';
import { resolveOrders } from '@/lib/roster';
import { targetSaveSchema, firstIssue } from '@/lib/validation';

export const runtime = 'nodejs';

export async function GET() {
  try {
    return NextResponse.json({ targets: listTargets() });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON' }, { status: 400 });
  }
  const parsed = targetSaveSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  const input = parsed.data;
  try {
    assertHttpUrl(input.url);
  } catch (err) {
    return NextResponse.json({ error: (err as ProtocolError).message }, { status: 400 });
  }
  const first = listCandidates()[0];
  const orders = resolveOrders(input.orders, first?.fields);
  const responseConfig = {
    runsPath: input.responseConfig?.runsPath ?? '',
    decisionPath: input.responseConfig?.decisionPath ?? '',
    stepsPath: input.responseConfig?.stepsPath ?? '',
  };
  try {
    const saved = upsertTarget('live', {
      kind: 'live',
      name: input.name,
      url: input.url,
      method: input.method,
      requestTemplate: input.requestTemplate?.trim() ? input.requestTemplate : DEFAULT_REQUEST_TEMPLATE,
      responseConfig:
        responseConfig.runsPath || responseConfig.decisionPath || responseConfig.stepsPath
          ? responseConfig
          : DEFAULT_RESPONSE_CONFIG,
      orders,
    });
    return NextResponse.json({ target: saved });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST() {
  const existing = getTarget('live');
  if (!existing) return NextResponse.json({ error: 'No live target saved' }, { status: 404 });
  return NextResponse.json({ target: existing });
}
