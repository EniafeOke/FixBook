import { calculateBalance } from '../lib/money';

export type JobStatus = 'waiting' | 'fixing' | 'waiting_for_part' | 'ready' | 'collected';

export type JobType = 'hardware' | 'software' | 'both';

export type BackupStatus = 'not_started' | 'backed_up' | 'declined' | 'skipped';

export interface Shop {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  updated_at: string;
}

export interface Job {
  id: string;
  owner_id: string;
  customer_name: string;
  customer_phone: string;
  device_model: string;
  photo_path: string | null;
  photo_sha256: string | null;
  accessories: string | null;
  fault: string;
  job_type: JobType;
  data_to_keep: string | null;
  backup_status: BackupStatus | null;
  status: JobStatus;
  due_date: string | null;
  price_ngn: number;
  deposit_ngn: number;
  collected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BackupJob {
  id: string;
  updated_at: string;
  photo_sha256: string | null;
  photo_data_url: string | null;
}

export interface BackupArchive {
  schema_version: 1;
  exported_at: string;
  shop: {
    name: string;
    phone: string;
    address: string;
  };
  jobs: BackupJob[];
}

export const JOB_STATUSES: JobStatus[] = [
  'waiting',
  'fixing',
  'waiting_for_part',
  'ready',
  'collected',
];

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  waiting: 'Waiting',
  fixing: 'Fixing',
  waiting_for_part: 'Waiting for part',
  ready: 'Ready',
  collected: 'Collected',
};

/** CSS class suffix for each status badge, mapped to the tokens in SPEC.md. */
export const JOB_STATUS_TONES: Record<JobStatus, string> = {
  waiting: 'slate',
  fixing: 'amber',
  waiting_for_part: 'orange',
  ready: 'emerald',
  collected: 'zinc',
};

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  hardware: 'Hardware',
  software: 'Software',
  both: 'Hardware + Software',
};

export const BACKUP_STATUS_LABELS: Record<BackupStatus, string> = {
  not_started: 'Not started',
  backed_up: 'Backed up',
  declined: 'Declined',
  skipped: 'Skipped',
};

/** balance = Math.max(0, price_ngn - deposit_ngn) */
export function jobBalance(job: Pick<Job, 'price_ngn' | 'deposit_ngn'>): number {
  return calculateBalance(job.price_ngn, job.deposit_ngn);
}
