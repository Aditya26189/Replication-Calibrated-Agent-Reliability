import type { Metadata } from 'next';
import { listCandidates, listTargets } from '@/lib/db';
import { RunForm } from '@/components/run-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'New study' };

export default async function RunPage({ searchParams }: { searchParams: Promise<{ target?: string }> }) {
  const { target } = await searchParams;
  const targets = listTargets();
  const candidates = listCandidates();
  const rosterSource = candidates[0]?.source ?? null;

  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">New study</div>
        <h1 className="display page-title">Run it fifty times, in both orders.</h1>
        <p className="deck">
          Every candidate gets two calls: fields in stored order, then the identical values with the key sequence
          reversed. Each call asks for up to 50 runs, and every returned decision and step is stored in SQLite.
        </p>
      </div>
      <RunForm
        targets={targets}
        rosterCount={candidates.length}
        rosterSource={rosterSource}
        initialTarget={target === 'calibration' ? 'calibration' : undefined}
      />
    </div>
  );
}
