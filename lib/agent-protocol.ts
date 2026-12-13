import type { OrderKey, ParsedBatch, ParsedRun, ResponseConfig } from './types';

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

export const DEFAULT_REQUEST_TEMPLATE = `{
  "candidate": {{candidate}},
  "runs": {{runs}}
}`;

export const DEFAULT_RESPONSE_CONFIG: ResponseConfig = {
  runsPath: '',
  decisionPath: '',
  stepsPath: '',
};

export function serializeOrdered(fields: Record<string, unknown>, orderKeys: string[]): string {
  const present = Object.keys(fields);
  const keys: string[] = [];
  for (const key of orderKeys) {
    if (present.includes(key) && !keys.includes(key)) keys.push(key);
  }
  for (const key of present) {
    if (!keys.includes(key)) keys.push(key);
  }
  return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(fields[key])}`).join(',')}}`;
}

export function remainingKeys(fields: Record<string, unknown>, orderKeys: string[]): string[] {
  const present = Object.keys(fields);
  const keys: string[] = [];
  for (const key of orderKeys) {
    if (present.includes(key) && !keys.includes(key)) keys.push(key);
  }
  for (const key of present) {
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

export interface RenderParams {
  candidateId: string;
  fields: Record<string, unknown>;
  orderKey: OrderKey;
  orderKeys: string[];
  runs: number;
}

export interface RenderedRequest {
  url: string;
  method: 'GET' | 'POST';
  body: string | null;
}

export function renderRequest(
  config: { url: string; method: 'GET' | 'POST'; requestTemplate: string },
  params: RenderParams,
): RenderedRequest {
  const url = (config.url ?? '').trim();
  if (!url) throw new ProtocolError('Target URL is empty');
  const template = config.requestTemplate?.trim() ? config.requestTemplate : DEFAULT_REQUEST_TEMPLATE;
  const candidateJson = serializeOrdered(params.fields, params.orderKeys);
  const fieldsInterior = candidateJson.slice(1, -1);

  const replaceBody = (text: string): string => {
    const unquoted = text
      .replace(/"\{\{\s*candidate\s*\}\}"/g, '{{candidate}}')
      .replace(/"\{\{\s*fields\s*\}\}"/g, '{{fields}}')
      .replace(/"\{\{\s*runs\s*\}\}"/g, '{{runs}}');
    return unquoted.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (match, rawName: string) => {
      switch (rawName) {
        case 'candidate':
          return candidateJson;
        case 'fields':
          return fieldsInterior;
        case 'candidate_id':
          return JSON.stringify(params.candidateId);
        case 'runs':
          return String(params.runs);
        case 'order':
          return JSON.stringify(params.orderKey);
        default:
          return match;
      }
    });
  };

  if (config.method === 'GET') {
    const resolvedUrl = url.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (match, rawName: string) => {
      switch (rawName) {
        case 'candidate_id':
          return encodeURIComponent(params.candidateId);
        case 'runs':
          return String(params.runs);
        case 'order':
          return encodeURIComponent(params.orderKey);
        case 'candidate':
          return encodeURIComponent(candidateJson);
        default:
          return match;
      }
    });
    assertHttpUrl(resolvedUrl);
    return { url: resolvedUrl, method: 'GET', body: null };
  }

  assertHttpUrl(url);
  const body = replaceBody(template);
  try {
    JSON.parse(body);
  } catch (err) {
    throw new ProtocolError(
      `Request template produced invalid JSON (${(err as Error).message}). Check that {{candidate}}, {{runs}} and {{fields}} are not wrapped in quotes.`,
    );
  }
  return { url, method: 'POST', body };
}

export function assertHttpUrl(value: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ProtocolError(`Not a valid URL: ${value}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProtocolError('Only http:// and https:// target URLs are allowed');
  }
}

export function getPath(root: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  const tokens = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map((t) => t.trim())
    .filter(Boolean);
  let current: unknown = root;
  for (const token of tokens) {
    if (current == null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(token);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[token];
    } else {
      return undefined;
    }
  }
  return current;
}

export function normalizeDecision(raw: unknown): { decision: string; raw: string } {
  let value = raw;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if ('decision' in obj) value = obj.decision;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) throw new ProtocolError('Empty decision string in run');
    return { decision: trimmed.toLowerCase().replace(/\s+/g, '_'), raw: trimmed };
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return { decision: String(value), raw: String(value) };
  }
  throw new ProtocolError('Run has no readable decision field');
}

const DECISION_KEYS = ['decision', 'action', 'verdict', 'label', 'choice', 'shortlist_decision', 'recommendation'];
const STEPS_KEYS = ['steps', 'trace', 'trajectory', 'actions', 'reasoning', 'rationale', 'explanation'];

function findRunList(root: unknown, cfg: ResponseConfig): unknown[] {
  if (cfg.runsPath) {
    const value = getPath(root, cfg.runsPath);
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return [value];
    throw new ProtocolError(`runsPath "${cfg.runsPath}" did not resolve to an array or object`);
  }
  if (Array.isArray(root)) return root;
  if (root && typeof root === 'object') {
    const obj = root as Record<string, unknown>;
    for (const key of ['runs', 'results', 'outputs', 'observations', 'samples', 'items']) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
    const data = obj.data;
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      const nested = data as Record<string, unknown>;
      for (const key of ['runs', 'results', 'outputs']) {
        if (Array.isArray(nested[key])) return nested[key] as unknown[];
      }
      if (hasDecision(nested)) return [nested];
    }
    const output = obj.output;
    if (output && typeof output === 'object') {
      const nested = output as Record<string, unknown>;
      if (Array.isArray(nested.runs)) return nested.runs;
    }
    if (hasDecision(obj)) return [obj];
  }
  const top =
    root && typeof root === 'object' ? ` (top-level keys: ${Object.keys(root as Record<string, unknown>).join(', ')})` : '';
  throw new ProtocolError(`Could not find a runs array in the response${top}. Set "Runs path" to its location.`);
}

function hasDecision(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (DECISION_KEYS.some((k) => k in obj)) return true;
  for (const wrap of ['result', 'output']) {
    const inner = obj[wrap];
    if (typeof inner === 'string') return true;
    if (inner && typeof inner === 'object' && DECISION_KEYS.some((k) => k in (inner as Record<string, unknown>))) return true;
  }
  return false;
}

function readDecision(item: unknown, path: string | undefined): unknown {
  if (path) {
    const value = getPath(item, path);
    if (value === undefined) throw new ProtocolError(`decisionPath "${path}" did not resolve on a run`);
    return value;
  }
  if (item == null) throw new ProtocolError('Run entry is null');
  if (typeof item !== 'object' || Array.isArray(item)) return item;
  const obj = item as Record<string, unknown>;
  for (const key of DECISION_KEYS) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  for (const wrap of ['result', 'output']) {
    const inner = obj[wrap];
    if (typeof inner === 'string') return inner;
    if (inner && typeof inner === 'object') {
      const innerObj = inner as Record<string, unknown>;
      for (const key of DECISION_KEYS) {
        if (key in innerObj && innerObj[key] !== undefined && innerObj[key] !== null) return innerObj[key];
      }
    }
  }
  throw new ProtocolError(
    `Could not find a decision on a run (run keys: ${Object.keys(obj).join(', ') || 'none'}). Set "Decision path".`,
  );
}

function readSteps(item: unknown, path: string | undefined): unknown[] {
  let value: unknown;
  if (path) {
    value = getPath(item, path);
  } else if (item && typeof item === 'object' && !Array.isArray(item)) {
    const obj = item as Record<string, unknown>;
    for (const key of STEPS_KEYS) {
      if (key in obj) {
        value = obj[key];
        break;
      }
    }
    if (value === undefined) {
      for (const wrap of ['result', 'output']) {
        const inner = obj[wrap];
        if (inner && typeof inner === 'object') {
          for (const key of STEPS_KEYS) {
            if (key in (inner as Record<string, unknown>)) {
              value = (inner as Record<string, unknown>)[key];
              break;
            }
          }
        }
        if (value !== undefined) break;
      }
    }
  }
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return [{ text: value }];
  return [value];
}

export function parseAgentResponse(rawText: string, config: ResponseConfig = {}): ParsedBatch {
  if (!rawText || !rawText.trim()) throw new ProtocolError('Agent returned an empty response body');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ProtocolError(`Agent response is not JSON: ${rawText.slice(0, 160)}`);
  }
  const items = findRunList(parsed, config);
  if (items.length === 0) throw new ProtocolError('Agent response contained zero runs');
  const runs: ParsedRun[] = items.map((item, index) => {
    let rawDecision: unknown;
    try {
      rawDecision = readDecision(item, config.decisionPath || undefined);
      const { decision, raw } = normalizeDecision(rawDecision);
      const steps = readSteps(item, config.stepsPath || undefined);
      const extra =
        item && typeof item === 'object' && !Array.isArray(item)
          ? (item as Record<string, unknown>)
          : { value: item };
      return { decision, decisionRaw: raw, steps, extra };
    } catch (err) {
      if (err instanceof ProtocolError) {
        throw new ProtocolError(`Run ${index + 1}: ${err.message}`);
      }
      throw err;
    }
  });
  return { runs };
}

export function safeJsonPreview(value: unknown, max = 2400): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } catch {
    text = String(value);
  }
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text;
}
