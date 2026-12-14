import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">404</div>
        <h1 className="display page-title">That study is not in the lab book.</h1>
        <p className="deck">
          The page or study you asked for does not exist in this database. It may have been created in another workspace
          or database file.
        </p>
        <div className="btn-row mt-6">
          <Link href="/" className="btn btn-primary">
            Back to overview
          </Link>
          <Link href="/run" className="btn btn-secondary">
            Start a study
          </Link>
        </div>
      </div>
    </div>
  );
}
