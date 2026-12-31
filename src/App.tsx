import { useEffect, useState } from 'react';
import BottomNav, { TABS, type TabId } from './components/BottomNav';
import JobFormModal from './components/JobFormModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import fixtureJobs from './fixtures/jobs.json';
import JobsPage from './pages/JobsPage';
import ShopPage from './pages/ShopPage';
import TodayPage from './pages/TodayPage';
import type { Job } from './types/fixbook';

const USE_MOCK_DATA = import.meta.env.VITE_USE_MOCK_DATA === 'true';
const APP_NAME = import.meta.env.VITE_APP_NAME || 'FixBook';

const MOCK_JOBS: Job[] = fixtureJobs as Job[];

const MOCK_SHOP = {
  name: 'FixBook Demo Shop',
  phone: '0803 000 0000',
  address: '12 Allen Avenue, Ikeja, Lagos',
};

function tabFromHash(): TabId {
  const match = window.location.hash.match(/^#\/(today|jobs|shop)\b/);
  return (match?.[1] as TabId | undefined) ?? 'today';
}

function AppShell() {
  const [tab, setTab] = useState<TabId>(tabFromHash);
  const [newJobOpen, setNewJobOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [jobsRefreshKey, setJobsRefreshKey] = useState(0);
  const { user, loading, configured, error, signInWithGoogle, signOut } = useAuth();

  useEffect(() => {
    const onHashChange = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (tabFromHash() !== tab) {
      window.location.hash = `#/${tab}`;
    }
  }, [tab]);

  if (!USE_MOCK_DATA) {
    if (loading) {
      return (
        <div className="gate">
          <p className="empty-note">Loading…</p>
        </div>
      );
    }

    if (!configured) {
      return (
        <div className="gate">
          <div className="card sign-in-card">
            <span className="brand">{APP_NAME}</span>
            <h1>Sign-in is not set up</h1>
            <p className="auth-note">
              Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or start with VITE_USE_MOCK_DATA=true.
            </p>
          </div>
        </div>
      );
    }

    if (!user) {
      return (
        <div className="gate">
          <div className="card sign-in-card">
            <span className="brand">{APP_NAME}</span>
            <h1>Sign in to FixBook</h1>
            <p className="auth-note">Use your Google account to open your job book.</p>
            {error ? (
              <p className="auth-error" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="primary-btn"
              onClick={() => void signInWithGoogle()}
            >
              Continue with Google
            </button>
          </div>
        </div>
      );
    }
  }

  const activeLabel = TABS.find((item) => item.id === tab)?.label ?? 'Today';
  const mockJobs = USE_MOCK_DATA ? MOCK_JOBS : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <span className="brand">{APP_NAME}</span>
        <div className="top-bar-actions">
          {USE_MOCK_DATA ? <span className="mock-pill">Mock data</span> : null}
          {!USE_MOCK_DATA && user ? (
            <button type="button" className="sign-out-btn" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : null}
        </div>
      </header>

      <main className="app-main" aria-label={activeLabel}>
        {savedNotice ? (
          <p className="form-success" role="status">
            {savedNotice}
          </p>
        ) : null}
        {tab === 'today' && <TodayPage mockJobs={mockJobs} refreshKey={jobsRefreshKey} />}
        {tab === 'jobs' && <JobsPage mockJobs={mockJobs} refreshKey={jobsRefreshKey} />}
        {tab === 'shop' && <ShopPage mockShop={USE_MOCK_DATA ? MOCK_SHOP : null} />}
      </main>

      {!USE_MOCK_DATA && user && (tab === 'today' || tab === 'jobs') ? (
        <button
          type="button"
          className="fab"
          onClick={() => {
            setSavedNotice(null);
            setNewJobOpen(true);
          }}
        >
          + New Job
        </button>
      ) : null}

      {newJobOpen ? (
        <JobFormModal
          onClose={() => setNewJobOpen(false)}
          onSaved={(job) => {
            setSavedNotice(`Saved job for ${job.customer_name}.`);
            setJobsRefreshKey((key) => key + 1);
          }}
        />
      ) : null}

      <BottomNav active={tab} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
