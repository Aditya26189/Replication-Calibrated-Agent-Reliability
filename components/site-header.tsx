'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/roster', label: 'Roster' },
  { href: '/run', label: 'New study' },
  { href: '/connect', label: 'Connect' },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [hasLive, setHasLive] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('/api/targets', { cache: 'no-store' })
        .then((res) => res.json())
        .then((data: { targets?: Array<{ kind: string }> }) => {
          if (alive) setHasLive((data.targets ?? []).some((t) => t.kind === 'live'));
        })
        .catch(() => {
          if (alive) setHasLive(false);
        });
    };
    load();
    window.addEventListener('reliability:targets-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('reliability:targets-changed', load);
    };
  }, [pathname]);

  const statusClass = hasLive === true ? 'live' : hasLive === false ? 'calibration' : '';
  const statusLabel =
    hasLive === true ? 'Live target saved' : hasLive === false ? 'Calibration only' : 'Checking target';

  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Link href="/" className="brand" aria-label="Reliability Lab home">
          <span className="brand-mark">Reliability Lab</span>
          <span className="brand-sub">HQ-W27 · Track 04</span>
        </Link>
        <nav className="nav" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === '/'
                ? pathname === '/' || pathname.startsWith('/studies')
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="nav-link"
                aria-current={active ? 'page' : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <Link
          href="/connect"
          className={`status-pill ${statusClass}`}
          title="Target connection status"
        >
          <span className="status-dot" aria-hidden="true" />
          {statusLabel}
        </Link>
      </div>
    </header>
  );
}
