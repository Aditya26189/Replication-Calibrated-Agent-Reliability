import type { FieldOrders } from './types';

export class RosterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RosterError';
  }
}

export interface NormalizedCandidate {
  id: string;
  fields: Record<string, unknown>;
}

export function normalizeRoster(items: unknown): NormalizedCandidate[] {
  if (!Array.isArray(items)) throw new RosterError('Roster must be a JSON array of candidate objects');
  if (items.length === 0) throw new RosterError('Roster is empty');
  if (items.length > 200) throw new RosterError('Roster is too large (maximum 200 candidates)');
  const seen = new Set<string>();
  return items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new RosterError(`Candidate ${index + 1} is not a JSON object`);
    }
    const obj = item as Record<string, unknown>;
    const nestedFields =
      obj.fields && typeof obj.fields === 'object' && !Array.isArray(obj.fields)
        ? (obj.fields as Record<string, unknown>)
        : null;
    const fields = nestedFields ?? obj;
    if (Object.keys(fields).length === 0) {
      throw new RosterError(`Candidate ${index + 1} has no fields`);
    }
    const rawId =
      obj.id ?? obj.candidate_id ?? (nestedFields ? nestedFields.candidate_id : undefined) ?? (fields as Record<string, unknown>).candidate_id;
    const id = rawId !== undefined && rawId !== null && String(rawId).trim() ? String(rawId).trim() : `C${String(index + 1).padStart(2, '0')}`;
    if (seen.has(id)) throw new RosterError(`Duplicate candidate id "${id}" (candidate ${index + 1})`);
    seen.add(id);
    return { id, fields };
  });
}

export function resolveOrders(orders: Partial<FieldOrders> | undefined, firstFields: Record<string, unknown> | undefined): FieldOrders {
  const fieldsKeys = firstFields ? Object.keys(firstFields) : [];
  const aInput = Array.isArray(orders?.A) ? orders!.A.map((k) => String(k).trim()).filter(Boolean) : [];
  const bInput = Array.isArray(orders?.B) ? orders!.B.map((k) => String(k).trim()).filter(Boolean) : [];
  const A = aInput.length ? aInput : fieldsKeys;
  const B = bInput.length ? bInput : [...A].reverse();
  return { A, B };
}
