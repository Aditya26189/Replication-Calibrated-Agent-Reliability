import type { Metadata } from 'next';
import { listCandidates } from '@/lib/db';
import { RosterExplorer } from '@/components/roster-explorer';
import { RosterImport } from '@/components/roster-import';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Roster' };

export default function RosterPage() {
  const candidates = listCandidates();
  const source = candidates[0]?.source ?? null;
  const fieldNames = candidates[0] ? Object.keys(candidates[0].fields) : [];
  const isCalibration = source === 'calibration';

  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">Roster · {candidates.length} candidates</div>
        <h1 className="display page-title">The candidates under test.</h1>
        <p className="deck">
          {isCalibration
            ? 'Showing 40 synthetic calibration fixtures used to verify the instrument. If the task gave you the toy agent’s candidate roster, paste it below to replace them — key order is preserved exactly as written.'
            : 'Showing the roster you imported. Field order here is the Order A sequence; Order B reverses it. Past studies keep their own frozen snapshot of the candidates they ran on.'}
        </p>
      </div>

      <div className="space-y-3">
        {isCalibration ? (
          <div className="notice notice-warn">
            <strong>Calibration roster.</strong> These 40 candidates are synthetic fixtures, not the 40 candidates known
            to the HyperQuark toy agent. Replace them with the real roster when you have it.
          </div>
        ) : (
          <div className="notice notice-info">
            <strong>Imported roster.</strong> Field order is preserved per candidate; review the target’s Order A and
            Order B under <a className="link" href="/connect">Connect</a> after a swap.
          </div>
        )}
      </div>

      <div className="mt-5">
        <RosterImport source={source} count={candidates.length} fieldNames={fieldNames} />
      </div>

      <section className="section-gap" aria-label="Candidate list">
        <RosterExplorer candidates={candidates} />
      </section>
    </div>
  );
}
