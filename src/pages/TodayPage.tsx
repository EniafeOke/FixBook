import { useCallback, useEffect, useMemo, useState } from 'react';
import JobCard from '../components/JobCard';
import { calculateBalance, formatNaira } from '../lib/money';
import { listJobs } from '../services/jobs';
import type { Job } from '../types/fixbook';

function todayISO(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

interface TodaySection {
  key: string;
  title: string;
  jobs: Job[];
  empty: string;
  total: number;
}

function sumBalance(jobs: Job[]): number {
  return jobs.reduce(
    (sum, job) => sum + calculateBalance(job.price_ngn, job.deposit_ngn),
    0,
  );
}

interface TodayPageProps {
  mockJobs?: Job[] | null;
  refreshKey?: number;
}

export default function TodayPage({ mockJobs = null, refreshKey = 0 }: TodayPageProps) {
  const isMock = mockJobs !== null;
  const [jobs, setJobs] = useState<Job[]>(mockJobs ?? []);
  const [loading, setLoading] = useState(!isMock);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    if (mockJobs !== null) {
      setJobs(mockJobs);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setJobs(await listJobs());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [mockJobs]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs, refreshKey]);

  const today = todayISO();
  const openJobs = useMemo(() => jobs.filter((job) => job.status !== 'collected'), [jobs]);

  const sections = useMemo<TodaySection[]>(() => {
    const open = jobs.filter((job) => job.status !== 'collected');
    const dueToday = open.filter((job) => job.due_date === today);
    const overdue = open.filter((job) => job.due_date !== null && job.due_date < today);
    const readyUncollected = jobs.filter((job) => job.status === 'ready');
    const owing = jobs.filter(
      (job) => calculateBalance(job.price_ngn, job.deposit_ngn) > 0,
    );

    return [
      {
        key: 'due',
        title: 'Due Today',
        jobs: dueToday,
        empty: 'No jobs due today.',
        total: sumBalance(dueToday),
      },
      {
        key: 'overdue',
        title: 'Overdue',
        jobs: overdue,
        empty: 'No overdue jobs.',
        total: sumBalance(overdue),
      },
      {
        key: 'ready',
        title: 'Ready / Uncollected',
        jobs: readyUncollected,
        empty: 'No ready devices waiting for pickup.',
        total: sumBalance(readyUncollected),
      },
      {
        key: 'owing',
        title: 'Owing Balance',
        jobs: owing,
        empty: 'No outstanding balances.',
        total: sumBalance(owing),
      },
    ];
  }, [jobs, today]);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            {new Date().toLocaleDateString('en-NG', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
          <h1>Today</h1>
        </div>
        <span className="count-pill">{openJobs.length} open</span>
      </header>

      {loading ? (
        <p className="empty-note">Loading jobs…</p>
      ) : error ? (
        <div className="card">
          <p className="auth-error" role="alert">
            {error}
          </p>
          <button type="button" className="secondary-btn" onClick={() => void loadJobs()}>
            Try again
          </button>
        </div>
      ) : (
        sections.map((section) => (
          <div key={section.key} className="today-section">
            <div className="section-head">
              <h2>{section.title}</h2>
              <div className="section-meta">
                <span className="section-total tabular">{formatNaira(section.total)}</span>
                <span className="section-count">{section.jobs.length}</span>
              </div>
            </div>
            {section.jobs.length === 0 ? (
              <p className="empty-note">{section.empty}</p>
            ) : (
              <div className="stack">
                {section.jobs.map((job) => (
                  <JobCard key={`${section.key}-${job.id}`} job={job} />
                ))}
              </div>
            )}
          </div>
        ))
      )}
    </section>
  );
}
