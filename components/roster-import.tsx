'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { formatCount } from '@/lib/format';

interface RosterImportProps {
  source: string | null;
  count: number;
  fieldNames: string[];
}

export function RosterImport({ source, count, fieldNames }: RosterImportProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(source === 'calibration');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'import' | 'restore' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const submit = async (payload: { candidates?: unknown[]; restoreCalibration?: boolean }, mode: 'import' | 'restore') => {
    setError(null);
    setSuccess(null);
    setBusy(mode);
    try {
      const res = await fetch('/api/candidates/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Import failed (${res.status})`);
      setSuccess(
        mode === 'restore'
          ? `Calibration roster restored — ${formatCount(data.count)} synthetic fixtures.`
          : `Roster replaced — ${formatCount(data.count)} candidates imported from your JSON.`,
      );
      setText('');
      if (fileRef.current) fileRef.current.value = '';
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(null);
    }
  };

  const handleImport = () => {
    setError(null);
    setSuccess(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      setError(`That is not valid JSON: ${(err as Error).message}`);
      return;
    }
    const candidates = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { candidates?: unknown[] }).candidates)
        ? (parsed as { candidates: unknown[] }).candidates
        : null;
    if (!candidates) {
      setError('Expected a JSON array of candidates, or an object with a "candidates" array.');
      return;
    }
    void submit({ candidates }, 'import');
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const content = await file.text();
      setText(content);
    } catch {
      setError('Could not read that file.');
    }
  };

  return (
    <details className="disclosure card card-pad" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Import or replace the roster (JSON)</summary>
      <div className="pt-2" hidden={!open}>
        <p className="field-help">
          Paste a JSON array of candidates: plain objects holding the fields to send, or{' '}
          <code className="mono">{'{"id": "C01", "fields": {...}}'}</code> wrappers. Key order is preserved exactly as
          written. Ids come from <code className="mono">candidate_id</code> or <code className="mono">id</code>, otherwise
          default to C01, C02… Duplicate ids are rejected.
        </p>

        <div className="mt-4">
          <label className="field-label" htmlFor="roster-file">
            Load from a .json file
          </label>
          <input
            ref={fileRef}
            id="roster-file"
            className="input"
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>

        <div className="mt-4">
          <label className="field-label" htmlFor="roster-json">
            or paste the JSON here
          </label>
          <textarea
            id="roster-json"
            className="textarea"
            style={{ minHeight: 180 }}
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='[{"candidate_id": "C01", "name": "…", "skills": ["Python"], "years_experience": 6}]'
            spellCheck={false}
          />
        </div>

        {error ? (
          <div className="notice notice-err mt-4" role="alert">
            <strong>Roster not changed.</strong> {error}
          </div>
        ) : null}
        {success ? (
          <div className="notice notice-ok mt-4" role="status">
            <strong>Done.</strong> {success}{' '}
            <Link className="link" href="/connect">
              Review the field orders under Connect
            </Link>{' '}
            or <Link className="link" href="/run">start a study</Link>.
          </div>
        ) : null}

        <div className="btn-row mt-4">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleImport}
            disabled={busy !== null || !text.trim()}
          >
            {busy === 'import' ? 'Importing…' : `Replace roster (${count} current)`}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void submit({ restoreCalibration: true }, 'restore')}
            disabled={busy !== null || source === 'calibration'}
          >
            {busy === 'restore' ? 'Restoring…' : 'Restore calibration roster'}
          </button>
          {text ? (
            <button type="button" className="btn btn-ghost" onClick={() => setText('')} disabled={busy !== null}>
              Clear
            </button>
          ) : null}
        </div>
        {source === 'calibration' ? (
          <p className="field-help mt-3">
            Current source: calibration fixtures (synthetic, {fieldNames.length} fields per candidate). Replacing the
            roster keeps every past study intact — studies freeze their own candidate snapshot.
          </p>
        ) : (
          <p className="field-help mt-3">
            Current source: imported roster ({count} candidates). Past studies keep their own frozen candidate snapshot.
          </p>
        )}
      </div>
    </details>
  );
}
