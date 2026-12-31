import type { ReactNode } from 'react';

export type TabId = 'today' | 'jobs' | 'shop';

export const TABS: { id: TabId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'shop', label: 'Shop' },
];

function TabIcon({ tab }: { tab: TabId }): ReactNode {
  if (tab === 'today') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    );
  }
  if (tab === 'jobs') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h10" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 10l1.5-5h13L20 10" />
      <path d="M5 10v9h14v-9M9 19v-5h6v5" />
    </svg>
  );
}

export default function BottomNav({ active }: { active: TabId }) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      <div className="bottom-nav-inner">
        {TABS.map((tab) => (
          <a
            key={tab.id}
            href={`#/${tab.id}`}
            className={`nav-item${active === tab.id ? ' is-active' : ''}`}
            aria-current={active === tab.id ? 'page' : undefined}
          >
            <TabIcon tab={tab.id} />
            <span>{tab.label}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}
