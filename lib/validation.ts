import { z } from 'zod';

export const responseConfigSchema = z.object({
  runsPath: z.string().max(200).optional().default(''),
  decisionPath: z.string().max(200).optional().default(''),
  stepsPath: z.string().max(200).optional().default(''),
});

export const ordersSchema = z.object({
  A: z.array(z.string().max(200)).max(100).optional().default([]),
  B: z.array(z.string().max(200)).max(100).optional().default([]),
});

export const targetInputSchema = z.object({
  name: z.string().trim().min(1, 'Give the target a name').max(120),
  url: z.string().trim().min(1, 'Paste the agent URL').max(2000),
  method: z.enum(['GET', 'POST']).optional().default('POST'),
  requestTemplate: z.string().max(20000).optional().default(''),
  responseConfig: responseConfigSchema.optional().default({ runsPath: '', decisionPath: '', stepsPath: '' }),
  orders: ordersSchema.optional().default({ A: [], B: [] }),
});

export const targetSaveSchema = targetInputSchema.extend({
  kind: z.literal('live').optional().default('live'),
});

export const targetTestSchema = z.object({
  target: targetInputSchema,
  candidateId: z.string().max(200).optional(),
  runs: z.number().int().min(1).max(5).optional().default(2),
});

export const rosterImportSchema = z.object({
  candidates: z.array(z.unknown()).optional(),
  restoreCalibration: z.boolean().optional().default(false),
});

export const studyCreateSchema = z.object({
  targetKind: z.enum(['live', 'calibration']),
  runsPerOrder: z.number().int().min(1).max(50),
});

export const guardrailQuerySchema = z.object({
  n: z.coerce.number().int().min(1).max(50).optional(),
  k: z.coerce.number().int().min(1).max(50).optional(),
  gate: z.string().max(10).optional(),
});

export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Invalid request';
  const path = issue.path.length ? `${issue.path.join('.')}: ` : '';
  return `${path}${issue.message}`;
}
