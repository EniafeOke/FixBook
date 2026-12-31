import { formatNaira } from '../lib/money';
import { getNextJobStatus } from '../services/jobs';
import {
  BACKUP_STATUS_LABELS,
  JOB_STATUS_LABELS,
  JOB_STATUS_TONES,
  jobBalance,
  type Job,
  type JobStatus,
} from '../types/fixbook';

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span className={`badge badge-${JOB_STATUS_TONES[status]}`}>
      {JOB_STATUS_LABELS[status]}
    </span>
  );
}

interface JobCardProps {
  job: Job;
  onAdvance?: (job: Job) => void;
  onDelete?: (job: Job) => void;
  busy?: boolean;
}

export default function JobCard({ job, onAdvance, onDelete, busy = false }: JobCardProps) {
  const balance = jobBalance(job);
  const nextStatus = getNextJobStatus(job.status);
  const showBackup = job.job_type === 'software' || job.job_type === 'both';

  return (
    <article className="job-card">
      <div className="job-card-top">
        <div>
          <h3 className="job-customer">{job.customer_name}</h3>
          <p className="job-device">{job.device_model}</p>
        </div>
        <StatusBadge status={job.status} />
      </div>

      <p className="job-fault">{job.fault}</p>

      <div className="job-meta">
        <span>{job.customer_phone}</span>
        {job.due_date ? <span>Due {formatDate(job.due_date)}</span> : null}
        <span className="job-balance">
          {balance > 0 ? `${formatNaira(balance)} owing` : 'Fully paid'}
        </span>
      </div>

      <div className="job-money">
        <span>Price {formatNaira(job.price_ngn)}</span>
        <span>Deposit {formatNaira(job.deposit_ngn)}</span>
        <span>Balance {formatNaira(balance)}</span>
      </div>

      {job.accessories ? <p className="job-extra">Accessories: {job.accessories}</p> : null}
      {showBackup ? (
        <p className="job-extra">
          Data to keep: {job.data_to_keep || 'None noted'}
          {job.backup_status ? ` · Backup: ${BACKUP_STATUS_LABELS[job.backup_status]}` : ''}
        </p>
      ) : null}

      {onAdvance || onDelete ? (
        <div className="job-actions">
          {nextStatus && onAdvance ? (
            <button
              type="button"
              className="advance-btn"
              disabled={busy}
              onClick={() => onAdvance(job)}
            >
              Move to {JOB_STATUS_LABELS[nextStatus]}
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              className="delete-btn"
              disabled={busy}
              onClick={() => onDelete(job)}
            >
              Delete
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
