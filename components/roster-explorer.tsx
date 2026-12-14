'use client';

import { useMemo, useState } from 'react';
import type { CandidateRecord } from '@/lib/types';
import { valuePreview } from '@/lib/format';

function displayName(candidate: CandidateRecord): string {
  const fields = candidate.fields;
  for (const key of ['name', 'candidate_name', 'full_name']) {
    const value = fields[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return candidate.id;
}

function searchable(candidate: CandidateRecord): string {
  return `${candidate.id} ${JSON.stringify(candidate.fields)}`.toLowerCase();
}

function FieldsDisclosure({
  entries,
  fields,
}: {
  entries: [string, unknown][];
  fields: Record<string, unknown>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="disclosure" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Fields in stored order</summary>
      {open ? (
        <div className="pb-2">
          {entries.map(([key, value], index) => (
            <div className="kv-row" key={key}>
              <span className="kv-key">
                <span className="mr-1.5 inline-block w-4 text-right">{index + 1}</span>
                {key}
              </span>
              <span className="kv-val">{valuePreview(value)}</span>
            </div>
          ))}
          <pre className="code-block mt-3">{JSON.stringify(fields, null, 2)}</pre>
        </div>
      ) : null}
    </details>
  );
}

export function RosterExplorer({ candidates }: { candidates: CandidateRecord[] }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((c) => searchable(c).includes(q));
  }, [candidates, query]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-sm">
          <label className="field-label" htmlFor="roster-filter">
            Filter roster
          </label>
          <input
            id="roster-filter"
            className="input"
            type="search"
            placeholder="Name, id, skill, location…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="mono pb-2 text-[12px] muted" aria-live="polite">
          Showing {filtered.length} of {candidates.length}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-6 rounded-[var(--corner-md)] border border-dashed border-line p-8 text-center">
          <p className="text-[15px] font-semibold">No candidates match “{query}”.</p>
          <p className="mt-1 text-[13px] muted">Try a shorter term or clear the filter.</p>
          <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => setQuery('')}>
            Clear filter
          </button>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((candidate) => {
            const fields = candidate.fields;
            const entries = Object.entries(fields);
            const skills = Array.isArray(fields.skills)
              ? fields.skills.map(String)
              : typeof fields.skills === 'string'
                ? fields.skills.split(',').map((s) => s.trim()).filter(Boolean)
                : [];
            const years = fields.years_experience;
            const role =
              (typeof fields.current_role === 'string' && fields.current_role) ||
              (typeof fields.role_applied === 'string' && fields.role_applied) ||
              null;
            const location = typeof fields.location === 'string' ? fields.location : null;
            const summary = typeof fields.summary === 'string' ? fields.summary : null;
            return (
              <article key={candidate.id} className="card flex flex-col p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="mono text-[11px] uppercase tracking-[0.06em] muted">{candidate.id}</span>
                  <span className="mono text-[11px] muted">{entries.length} fields</span>
                </div>
                <h3 className="display mt-1.5 text-[1.35rem] leading-tight">{displayName(candidate)}</h3>
                {role ? <p className="mt-1 text-[13px] font-medium">{role}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] muted">
                  {years !== undefined && years !== null ? (
                    <span>
                      <b className="text-ink">{valuePreview(years)}</b> yrs experience
                    </span>
                  ) : null}
                  {location ? <span>{location}</span> : null}
                </div>
                {skills.length ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center rounded-full border border-line bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                ) : null}
                {summary ? <p className="mt-3 text-[13px] leading-relaxed muted">{summary}</p> : null}
                <div className="mt-auto pt-3">
                  <FieldsDisclosure entries={entries} fields={fields} />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
