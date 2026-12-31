import { useCallback, useEffect, useMemo, useState } from 'react';
import JobCard from '../components/JobCard';
import { downloadJobsCsv } from '../lib/csv';
import {
  deleteJob,
  getNextJobStatus,
  listJobs,
  updateJobStatus,
} from '../services/jobs';
import {
  JOB_STATUSES,
  JOB_STATUS_LABELS,
  type Job,
  type JobStatus,
} from '../types/fixbook';

type StatusFilter = 'all' | JobStatus;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

function matchesSearch(job: Job, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const haystack = [job.customer_name, job.customer_phone, job.device_model]
    .join(' ')
    .toLowerCase();
  if (haystack.includes(needle)) return true;

  const needleDigits = needle.replace(/\D/g, '');
  if (needleDigits.length > 0) {
    return job.customer_phone.replace(/\D/g, '').includes(needleDigits);
  }
  return false;
}

interface JobsPageProps {
  mockJobs?: Job[] | null;
  refreshKey?: number;
  onJobsChanged?: () => void;
}

export default function JobsPage({ mockJobs = null, refreshKey = 0, onJobsChanged }: JobsPageProps) {
  const isMock = mockJobs !== null;
  const [jobs, setJobs] = useState<Job[]>(mockJobs ?? []);
  const [loading, setLoading] = useState(!isMock);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const loadJobs = useCallback(async () => {
    if (mockJobs !== null) {
      setJobs(mockJobs);
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      setJobs(await listJobs());
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [mockJobs]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs, refreshKey]);

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = {
      all: jobs.length,
      waiting: 0,
      fixing: 0,
      waiting_for_part: 0,
      ready: 0,
      collected: 0,
    };
    for (const job of jobs) {
      result[job.status] += 1;
    }
    return result;
  }, [jobs]);

  const visibleJobs = useMemo(
    () =>
      jobs.filter(
        (job) =>
          (statusFilter === 'all' || job.status === statusFilter) &&
          matchesSearch(job, query),
      ),
    [jobs, statusFilter, query],
  );

  async function handleAdvance(job: Job): Promise<void> {
    const nextStatus = getNextJobStatus(job.status);
    if (!nextStatus) return;

    setActionError(null);
    setBusyId(job.id);
    try {
      if (isMock) {
        setJobs((current) =>
          current.map((item) =>
            item.id === job.id
              ? {
                  ...item,
                  status: nextStatus,
                  collected_at: nextStatus === 'collected' ? new Date().toISOString() : null,
                  updated_at: new Date().toISOString(),
                }
              : item,
          ),
        );
      } else {
        const updated = await updateJobStatus(job.id, nextStatus);
        setJobs((current) => current.map((item) => (item.id === job.id ? updated : item)));
        onJobsChanged?.();
      }
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(job: Job): Promise<void> {
    const confirmed = window.confirm(
      `Delete the job for ${job.customer_name}? This also removes the drop-off photo.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setBusyId(job.id);
    try {
      if (isMock) {
        setJobs((current) => current.filter((item) => item.id !== job.id));
      } else {
        await deleteJob(job);
        setJobs((current) => current.filter((item) => item.id !== job.id));
        onJobsChanged?.();
      }
    } catch (err) {
      // A photo cleanup error comes after the row is gone; reload to stay in sync.
      setActionError(errorMessage(err));
      if (!isMock) void loadJobs();
    } finally {
      setBusyId(null);
    }
  }

  function handleExport(): void {
    setActionError(null);
    try {
      downloadJobsCsv(visibleJobs);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  const filters: { id: StatusFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    ...JOB_STATUSES.map((status) => ({ id: status, label: JOB_STATUS_LABELS[status] })),
  ];

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">All repairs</p>
          <h1>Jobs</h1>
        </div>
        <span className="count-pill">{jobs.length} total</span>
      </header>

      <div className="search-wrap">
        <label className="sr-only" htmlFor="jobs-search">
          Search jobs
        </label>
        <input
          id="jobs-search"
          className="search-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name, phone, or device"
          autoComplete="off"
        />
      </div>

      <div className="filter-row" role="group" aria-label="Filter jobs by status">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={`filter-chip${statusFilter === filter.id ? ' is-active' : ''}`}
            aria-pressed={statusFilter === filter.id}
            onClick={() => setStatusFilter(filter.id)}
          >
            {filter.label} <span className="chip-count">{counts[filter.id]}</span>
          </button>
        ))}
      </div>

      {!loading && !loadError ? (
        <div className="jobs-tools">
          <p className="jobs-count-note">
            Showing {visibleJobs.length} of {jobs.length} jobs
          </p>
          <button
            type="button"
            className="secondary-btn export-btn"
            onClick={handleExport}
            disabled={visibleJobs.length === 0}
          >
            Export CSV
          </button>
        </div>
      ) : null}

      {actionError ? (
        <p className="auth-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {loading ? (
        <p className="empty-note">Loading jobs…</p>
      ) : loadError ? (
        <div className="card">
          <p className="auth-error" role="alert">
            {loadError}
          </p>
          <button type="button" className="secondary-btn" onClick={() => void loadJobs()}>
            Try again
          </button>
        </div>
      ) : visibleJobs.length === 0 ? (
        <div className="empty-card">
          <p>{jobs.length === 0 ? 'No jobs yet.' : 'No jobs match this view.'}</p>
          <p className="empty-note">
            {jobs.length === 0
              ? 'Tap + New Job to add a repair.'
              : 'Change the search or status filter.'}
          </p>
        </div>
      ) : (
        <div className="stack">
          {visibleJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              busy={busyId === job.id}
              onAdvance={(target) => void handleAdvance(target)}
              onDelete={(target) => void handleDelete(target)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
