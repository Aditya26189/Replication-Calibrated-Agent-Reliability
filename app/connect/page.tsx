import type { Metadata } from 'next';
import { candidateLabel, getTarget, listCandidates } from '@/lib/db';
import { ConnectForm } from '@/components/connect-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Connect target' };

export default function ConnectPage() {
  const live = getTarget('live');
  const candidates = listCandidates();
  const first = candidates[0] ?? null;
  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">Target connection</div>
        <h1 className="display page-title">Point the lab at the toy agent.</h1>
        <p className="deck">
          Paste the private web address from the task page. The address is saved in SQLite and called only from the
          server — nothing is sent anywhere else. Test one candidate before spending a full study on it.
        </p>
      </div>
      <ConnectForm
        initialLive={live}
        fieldNames={first ? Object.keys(first.fields) : []}
        firstCandidateId={first?.id ?? null}
        firstCandidateLabel={first ? candidateLabel(first) : null}
      />
    </div>
  );
}
