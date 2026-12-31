import {
  downloadBackupFile,
  findBackupFile,
  getBackupFileName,
  getDriveAccessToken,
  isDriveConfigured,
  uploadBackupFile,
} from '../lib/googleDrive';
import { dataUrlToBlob, sha256Hex } from '../lib/image';
import { JOB_PHOTOS_BUCKET, requireSupabase } from '../lib/supabase';
import {
  BACKUP_STATUS_LABELS,
  JOB_STATUSES,
  JOB_TYPE_LABELS,
  type BackupStatus,
  type Job,
  type JobStatus,
  type JobType,
} from '../types/fixbook';
import { assertNoPasswordFields, listJobs, photoObjectKey } from './jobs';
import { getShop, upsertShop } from './shops';

/**
 * One backup job entry: all Job fields plus the compressed photo as a data URL.
 * The four keys from SPEC (id, updated_at, photo_sha256, photo_data_url) are always present.
 */
export interface BackupJobRecord extends Job {
  photo_data_url: string | null;
}

/** Single archive format stored in fixbook-backup-v1.json (schema_version 1). */
export interface FixbookBackupArchive {
  schema_version: 1;
  exported_at: string;
  shop: {
    name: string;
    phone: string;
    address: string;
  };
  jobs: BackupJobRecord[];
}

export interface DriveBackupResult {
  fileName: string;
  jobCount: number;
  photoCount: number;
  action: 'created' | 'updated';
}

export interface LocalExportResult {
  fileName: string;
  jobCount: number;
  photoCount: number;
}

export interface RestoreSummary {
  jobCount: number;
  photosUploaded: number;
  photosSkipped: number;
  shopRestored: boolean;
}

const BACKUP_STATUSES = Object.keys(BACKUP_STATUS_LABELS) as BackupStatus[];
const JOB_TYPES = Object.keys(JOB_TYPE_LABELS) as JobType[];

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function asWholeNaira(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function asIsoOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the stored photo.'));
    reader.readAsDataURL(blob);
  });
}

function parseArchiveJob(raw: unknown, now: string): BackupJobRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file has an invalid job entry.');
  }
  const job = raw as Record<string, unknown>;
  // Backup files must never bring in password/PIN keys or password-like text.
  assertNoPasswordFields({ ...job, photo_data_url: null });
  const id = asText(job.id).trim();
  if (!id) throw new Error('Backup file has a job without an id.');

  const customerName = asText(job.customer_name).trim();
  const customerPhone = asText(job.customer_phone).trim();
  const deviceModel = asText(job.device_model).trim();
  const fault = asText(job.fault).trim();
  if (!customerName || !customerPhone || !deviceModel || !fault) {
    throw new Error(`Backup job ${id} is missing required fields.`);
  }

  const statusRaw = asText(job.status, 'waiting');
  const status = (JOB_STATUSES as string[]).includes(statusRaw)
    ? (statusRaw as JobStatus)
    : 'waiting';
  const jobTypeRaw = asText(job.job_type, 'hardware');
  const jobType = JOB_TYPES.includes(jobTypeRaw as JobType)
    ? (jobTypeRaw as JobType)
    : 'hardware';
  const backupStatusRaw = asText(job.backup_status);
  const backupStatus = BACKUP_STATUSES.includes(backupStatusRaw as BackupStatus)
    ? (backupStatusRaw as BackupStatus)
    : null;
  const photoDataUrl = asText(job.photo_data_url);

  return {
    id,
    owner_id: asText(job.owner_id),
    customer_name: customerName,
    customer_phone: customerPhone,
    device_model: deviceModel,
    photo_path: asNullableText(job.photo_path),
    photo_sha256: asNullableText(job.photo_sha256),
    accessories: asNullableText(job.accessories),
    fault,
    job_type: jobType,
    data_to_keep: asNullableText(job.data_to_keep),
    backup_status: backupStatus,
    status,
    due_date: asNullableText(job.due_date),
    price_ngn: asWholeNaira(job.price_ngn),
    deposit_ngn: asWholeNaira(job.deposit_ngn),
    collected_at: asNullableText(job.collected_at),
    created_at: asIsoOr(job.created_at, now),
    updated_at: asIsoOr(job.updated_at, now),
    photo_data_url: photoDataUrl.startsWith('data:image/') ? photoDataUrl : null,
  };
}

/** Parse and validate an archive file. Throws a clear error when the file is not valid. */
export function parseArchive(text: string): FixbookBackupArchive {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file is empty or invalid.');
  }
  const data = raw as Record<string, unknown>;
  if (data.schema_version !== 1) {
    throw new Error('Unsupported backup file version. Expected schema_version 1.');
  }
  const rawShop = (
    data.shop && typeof data.shop === 'object' ? data.shop : {}
  ) as Record<string, unknown>;
  if (!Array.isArray(data.jobs)) {
    throw new Error('Backup file has no jobs list.');
  }
  const now = new Date().toISOString();
  return {
    schema_version: 1,
    exported_at: asIsoOr(data.exported_at, now),
    shop: {
      name: asText(rawShop.name),
      phone: asText(rawShop.phone),
      address: asText(rawShop.address),
    },
    jobs: data.jobs.map((item) => parseArchiveJob(item, now)),
  };
}

async function loadStoredPhotoDataUrl(photoPath: string): Promise<string | null> {
  try {
    const supabase = requireSupabase();
    const { data, error } = await supabase.storage
      .from(JOB_PHOTOS_BUCKET)
      .download(photoObjectKey(photoPath));
    if (error || !data) return null;
    return await blobToDataUrl(data);
  } catch {
    // A missing photo object should not stop the rest of the backup.
    return null;
  }
}

async function buildSupabaseArchive(): Promise<FixbookBackupArchive> {
  const shop = await getShop();
  const jobs = await listJobs();
  const archiveJobs: BackupJobRecord[] = [];
  for (const job of jobs) {
    const photoDataUrl = job.photo_path ? await loadStoredPhotoDataUrl(job.photo_path) : null;
    archiveJobs.push({ ...job, photo_data_url: photoDataUrl });
  }
  return {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    shop: {
      name: shop?.name ?? '',
      phone: shop?.phone ?? '',
      address: shop?.address ?? '',
    },
    jobs: archiveJobs,
  };
}

/** Build an archive from local data only (mock mode fallback; no stored photos). */
export function buildLocalArchive(
  shop: { name: string; phone: string; address: string },
  jobs: Job[],
): FixbookBackupArchive {
  return {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    shop: { name: shop.name, phone: shop.phone, address: shop.address },
    jobs: jobs.map((job) => ({ ...job, photo_data_url: null })),
  };
}

/** Trigger a browser download of the archive JSON file. Returns the file name. */
export function exportArchiveFile(archive: FixbookBackupArchive): string {
  const fileName = getBackupFileName();
  const blob = new Blob([JSON.stringify(archive, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return fileName;
}

/**
 * Backup all jobs + shop + photos to the single Drive archive.
 * Creates fixbook-backup-v1.json on first run, then updates the same file.
 */
export async function backupToDrive(): Promise<DriveBackupResult> {
  if (!isDriveConfigured()) {
    throw new Error('Google Drive backup is not set up. Set VITE_GOOGLE_CLIENT_ID.');
  }
  const archive = await buildSupabaseArchive();
  const token = await getDriveAccessToken();
  const fileName = getBackupFileName();
  const { action } = await uploadBackupFile(token, fileName, JSON.stringify(archive));
  return {
    fileName,
    jobCount: archive.jobs.length,
    photoCount: archive.jobs.filter((job) => job.photo_data_url !== null).length,
    action,
  };
}

/**
 * Restore an archive into the signed-in account.
 * Upserts jobs by id. Photos are uploaded only when the stored SHA-256 differs
 * from the archive checksum (or the job has no stored photo yet).
 */
export async function restoreArchive(archive: FixbookBackupArchive): Promise<RestoreSummary> {
  const supabase = requireSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = userData.user;
  if (!user) throw new Error('You must be signed in.');

  let shopRestored = false;
  if (archive.shop.name.trim() !== '') {
    await upsertShop({
      name: archive.shop.name,
      phone: archive.shop.phone,
      address: archive.shop.address,
    });
    shopRestored = true;
  }

  const existing = await listJobs();
  const existingById = new Map(existing.map((job) => [job.id, job]));
  let photosUploaded = 0;
  let photosSkipped = 0;

  for (const job of archive.jobs) {
    const existingJob = existingById.get(job.id);
    let photoPath: string | null = existingJob?.photo_path ?? null;
    let photoSha: string | null = job.photo_sha256 ?? existingJob?.photo_sha256 ?? null;

    if (job.photo_data_url) {
      const blob = dataUrlToBlob(job.photo_data_url);
      const sha = job.photo_sha256 ?? (await sha256Hex(blob));
      photoSha = sha;

      if (existingJob && existingJob.photo_path && existingJob.photo_sha256 === sha) {
        photoPath = existingJob.photo_path;
        photosSkipped += 1;
      } else {
        const objectKey = `${user.id}/${job.id}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from(JOB_PHOTOS_BUCKET)
          .upload(objectKey, blob, { contentType: 'image/jpeg', upsert: true });
        if (uploadError) {
          throw new Error(`Photo restore failed for job ${job.id}: ${uploadError.message}`);
        }
        photoPath = `${JOB_PHOTOS_BUCKET}/${objectKey}`;
        photosUploaded += 1;
      }
    }

    const row = {
      id: job.id,
      owner_id: user.id,
      customer_name: job.customer_name,
      customer_phone: job.customer_phone,
      device_model: job.device_model,
      photo_path: photoPath,
      photo_sha256: photoSha,
      accessories: job.accessories,
      fault: job.fault,
      job_type: job.job_type,
      data_to_keep: job.data_to_keep,
      backup_status: job.backup_status,
      status: job.status,
      due_date: job.due_date,
      price_ngn: job.price_ngn,
      deposit_ngn: job.deposit_ngn,
      collected_at: job.collected_at,
      created_at: job.created_at,
      updated_at: job.updated_at,
    };

    // Final guard before the row reaches the database.
    assertNoPasswordFields(row as unknown as Record<string, unknown>);

    const { error } = await supabase.from('jobs').upsert(row, { onConflict: 'id' });
    if (error) throw new Error(error.message);
  }

  return {
    jobCount: archive.jobs.length,
    photosUploaded,
    photosSkipped,
    shopRestored,
  };
}

/** Download the single archive from Google Drive and restore it. */
export async function restoreFromDrive(): Promise<RestoreSummary> {
  if (!isDriveConfigured()) {
    throw new Error('Google Drive backup is not set up. Set VITE_GOOGLE_CLIENT_ID.');
  }
  const token = await getDriveAccessToken();
  const fileName = getBackupFileName();
  const file = await findBackupFile(token, fileName);
  if (!file) {
    throw new Error(`No Google Drive backup named ${fileName} was found.`);
  }
  const text = await downloadBackupFile(token, file.id);
  const archive = parseArchive(text);
  return restoreArchive(archive);
}

/** Local JSON fallback: export the archive as a downloaded file. */
export async function exportLocalBackup(): Promise<LocalExportResult> {
  const archive = await buildSupabaseArchive();
  const fileName = exportArchiveFile(archive);
  return {
    fileName,
    jobCount: archive.jobs.length,
    photoCount: archive.jobs.filter((job) => job.photo_data_url !== null).length,
  };
}
