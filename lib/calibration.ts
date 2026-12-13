/**
 * Known-answer calibration fixture.
 *
 * This is a deterministic synthetic target used to verify the measurement pipeline
 * (request -> batch -> parse -> store -> metrics) without the private HyperQuark
 * agent. It is NOT the toy shortlisting agent and its output must never be reported
 * as the agent's behaviour. It deliberately produces run-to-run noise near the
 * threshold and a small field-order bias so every metric has something to measure.
 */

const REQUIRED = ['python', 'sql', 'docker', 'aws'];
const NICE = ['kubernetes', 'postgresql', 'redis', 'go', 'spark', 'airflow', 'kafka'];

const SHORTLIST_AT = 7.4;
const HOLD_AT = 5.2;
const MAX_NICE_CREDIT = 4;

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function skillsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((s) => String(s).toLowerCase().trim());
  if (typeof value === 'string') return value.split(/[,;/|]/).map((s) => s.toLowerCase().trim());
  return [];
}

function extractCandidate(parsed: unknown): { candidate: Record<string, unknown>; runs: number } {
  const body = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const rawRuns = Number(body.runs ?? 1);
  const runs = Math.max(1, Math.min(50, Number.isFinite(rawRuns) ? Math.floor(rawRuns) : 1));
  if (body.candidate && typeof body.candidate === 'object' && !Array.isArray(body.candidate)) {
    return { candidate: body.candidate as Record<string, unknown>, runs };
  }
  const { runs: _ignored, ...rest } = body;
  return { candidate: rest, runs };
}

export interface CalibrationResponse {
  runs: Array<{ decision: string; steps: Array<Record<string, unknown>> }>;
}

export function calibrationResponse(rawBody: string): CalibrationResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new Error('Calibration fixture expected a JSON request body');
  }
  const { candidate, runs } = extractCandidate(parsed);
  const keys = Object.keys(candidate);
  const canonical = keys
    .slice()
    .sort()
    .map((k) => `${k}:${JSON.stringify(candidate[k])}`)
    .join('|');
  const orderSignature = keys.join('>');

  const skills = skillsOf(candidate.skills);
  const years = Number(candidate.years_experience) || 0;
  const matchedRequired = REQUIRED.filter((s) => skills.includes(s));
  const matchedNice = NICE.filter((s) => skills.includes(s));
  const education = String(candidate.education ?? '').toLowerCase();

  let base = 0;
  base += Math.min(Math.max(years, 0), 10) * 0.45;
  base += matchedRequired.length * 1.35;
  base += Math.min(matchedNice.length, MAX_NICE_CREDIT) * 0.35;
  if (/computer science|information technology|software engineering|b\.?tech|b\.?e\.|m\.?tech|m\.?sc/.test(education)) {
    base += 0.7;
  }
  if (years >= 5 && matchedRequired.length === REQUIRED.length) base += 0.6;
  base += ((fnv1a(canonical) % 1000) / 1000) * 0.5 - 0.25;

  const firstKey = keys[0] ?? '';
  const lastKey = keys[keys.length - 1] ?? '';
  const orderSign = fnv1a(`${canonical}#${orderSignature}`) % 2 === 0 ? 1 : -1;
  const orderBias = 0.4 * orderSign + (firstKey === 'candidate_id' ? 0.14 : -0.14) + (lastKey === 'summary' ? 0.08 : 0);

  const out: CalibrationResponse['runs'] = [];
  for (let i = 0; i < runs; i++) {
    const rng = mulberry32(fnv1a(`${canonical}#${orderSignature}#run#${i}`) ^ 0x9e3779b9);
    const noise = gaussian(rng) * 0.56;
    const emph = rng();
    const score = base + orderBias + noise;
    const decision = score >= SHORTLIST_AT ? 'shortlist' : score >= HOLD_AT ? 'hold' : 'reject';

    const steps: Array<Record<string, unknown>> = [
      {
        step: 1,
        action: 'read_fields',
        detail: `Read ${keys.length} fields in order: ${keys.join(' -> ')}`,
      },
      {
        step: 2,
        action: 'match_requirements',
        detail: `Matched required: ${matchedRequired.join(', ') || 'none'}; missing: ${
          REQUIRED.filter((s) => !matchedRequired.includes(s)).join(', ') || 'none'
        }`,
      },
      {
        step: 3,
        action: 'score',
        detail:
          emph > 0.5
            ? `Weighted fit ${score.toFixed(2)}; years weighted ${(Math.min(Math.max(years, 0), 10) * 0.45).toFixed(2)}, skills weighted ${(matchedRequired.length * 1.35).toFixed(2)}`
            : `Weighted fit ${score.toFixed(2)} against shortlist ${SHORTLIST_AT.toFixed(1)} / hold ${HOLD_AT.toFixed(1)}`,
      },
    ];
    if (rng() < 0.4) {
      steps.push({
        step: 4,
        action: 'recheck',
        detail: emph > 0.5 ? 'Re-read summary for ownership signals' : 'Re-read notice period and location',
      });
    }
    steps.push({
      step: steps.length + 1,
      action: 'decide',
      detail: decision === 'shortlist' ? 'Advance to recruiter screen' : decision === 'hold' ? 'Hold for comparison' : 'Do not advance',
    });
    out.push({ decision, steps });
  }
  return { runs: out };
}

export function calibrationRaw(rawBody: string): string {
  return JSON.stringify(calibrationResponse(rawBody));
}
