import {
  BACKUP_STATUS_LABELS,
  JOB_STATUS_LABELS,
  JOB_TYPE_LABELS,
  jobBalance,
  type Job,
} from '../types/fixbook';

/** UTF-8 byte order mark so Excel opens the file with the right encoding. */
export const UTF8_BOM = '\uFEFF';

const CSV_HEADERS = [
  'Job ID',
  'Created At',
  'Due Date',
  'Customer Name',
  'Customer Phone',
  'Device Model',
  'Fault',
  'Accessories',
  'Job Type',
  'Status',
  'Data To Keep',
  'Backup Status',
  'Price (NGN)',
  'Deposit (NGN)',
  'Balance (NGN)',
  'Collected At',
  'Photo SHA-256',
];

/**
 * Escapes one CSV cell.
 * 1. Formula-injection guard: prefix cells that start with =, +, -, @ or ' (also after spaces/tabs)
 *    with a single quote so spreadsheet apps treat them as text.
 * 2. Quote cells that contain a quote, comma, newline, or carriage return, and double inner quotes.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';

  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  let text = value;
  if (/^[\s]*[=+\-@']/.test(text) || /^[\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function jobRow(job: Job): (string | number | null | undefined)[] {
  return [
    job.id,
    job.created_at,
    job.due_date,
    job.customer_name,
    job.customer_phone,
    job.device_model,
    job.fault,
    job.accessories,
    JOB_TYPE_LABELS[job.job_type] ?? job.job_type,
    JOB_STATUS_LABELS[job.status] ?? job.status,
    job.data_to_keep,
    job.backup_status ? BACKUP_STATUS_LABELS[job.backup_status] ?? job.backup_status : null,
    job.price_ngn,
    job.deposit_ngn,
    jobBalance(job),
    job.collected_at,
    job.photo_sha256,
  ];
}

/** Build a full CSV document: UTF-8 BOM, header row, and one row per job. */
export function buildJobsCsv(jobs: Job[]): string {
  const lines = [CSV_HEADERS.map(escapeCsvCell).join(',')];
  for (const job of jobs) {
    lines.push(jobRow(job).map(escapeCsvCell).join(','));
  }
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

/** File name like fixbook-jobs-2026-12-31.csv (local date). */
export function csvFileName(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `fixbook-jobs-${date.getFullYear()}-${month}-${day}.csv`;
}

/** Trigger a browser download for the given CSV text. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Build and download a CSV export for the given jobs. */
export function downloadJobsCsv(jobs: Job[], filename: string = csvFileName()): void {
  downloadCsv(filename, buildJobsCsv(jobs));
}
