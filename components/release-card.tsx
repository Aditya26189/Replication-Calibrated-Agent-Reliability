export function ReleaseCard({ studyId }: { studyId: string }) {
  const base = `/api/studies/${encodeURIComponent(studyId)}/release`;
  return (
    <div className="card card-pad" id="release">
      <div className="eyebrow">Research release</div>
      <h2 className="display mt-2 text-[1.6rem] leading-tight">Report pack, one click</h2>
      <p className="mt-2 max-w-[62ch] text-[14px]">
        The bundle freezes this study: findings memo with methods, thresholds and CIs; the full snapshot (config,
        roster snapshot and every stored observation); the raw runs CSV; and a CLI rerun recipe. A SHA-256 manifest
        ties each artifact to the stored rows it was computed from.
      </p>
      <div className="btn-row mt-4">
        <a className="btn btn-primary" href={`${base}?part=bundle`} download>
          Download bundle (JSON)
        </a>
        <a className="btn btn-secondary" href={`${base}?part=memo`} download>
          Findings memo (MD)
        </a>
        <a className="btn btn-secondary" href={`${base}?part=snapshot`} download>
          Frozen snapshot (JSON)
        </a>
        <a className="btn btn-secondary" href={`${base}?part=csv`} download>
          Runs (CSV)
        </a>
      </div>
      <p className="mt-3 text-[12px] muted">
        The memo is regenerated from stored observations on download; hashes in the manifest change only when the
        underlying study data does.
      </p>
    </div>
  );
}
