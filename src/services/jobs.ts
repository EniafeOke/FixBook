import type { CompressedImage } from '../lib/image';
import { JOB_PHOTOS_BUCKET, requireSupabase } from '../lib/supabase';
import type { BackupStatus, Job, JobStatus, JobType } from '../types/fixbook';

export interface NewJobInput {
  customer_name: string;
  customer_phone: string;
  device_model: string;
  accessories: string;
  fault: string;
  job_type: JobType;
  data_to_keep: string;
  backup_status: BackupStatus;
  due_date: string;
  price_ngn: number;
  deposit_ngn: number;
}

const PASSWORD_KEY_PATTERN = /(^|_)(password|passcode|pin|pattern)($|_)/i;
const PASSWORD_VALUE_PATTERN = /\b(password|passcode|pin|pattern)\s*[:=-]\s*\S+/i;

/** True when free text looks like a labelled password/PIN, e.g. "password: 1234". */
export function containsPasswordLikeValue(value: string): boolean {
  return PASSWORD_VALUE_PATTERN.test(value);
}

/**
 * UI/schema guard: FixBook never stores device passwords or PINs.
 * Rejects password-named keys and free-text values that look like a password entry.
 */
export function assertNoPasswordFields(input: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(input)) {
    if (
      PASSWORD_KEY_PATTERN.test(key) &&
      value !== null &&
      value !== undefined &&
      String(value).trim() !== ''
    ) {
      throw new Error('Do not store device passwords or PINs.');
    }
    if (typeof value === 'string' && containsPasswordLikeValue(value)) {
      throw new Error('Remove password or PIN details before saving.');
    }
  }
}

function requireText(value: string, message: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(message);
  return trimmed;
}

function nonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Save a new job for the signed-in owner.
 * When a photo is present: upload compressed JPEG to job-photos/{owner_id}/{job_id}.jpg,
 * store its SHA-256, then insert the job row. If the insert fails, the uploaded object is removed.
 */
export async function createJob(input: NewJobInput, photo?: CompressedImage | null): Promise<Job> {
  const supabase = requireSupabase();

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = userData.user;
  if (!user) throw new Error('You must be signed in.');

  assertNoPasswordFields(input as unknown as Record<string, unknown>);

  const customerName = requireText(input.customer_name, 'Customer name is required.');
  const customerPhone = requireText(input.customer_phone, 'Customer phone is required.');
  const deviceModel = requireText(input.device_model, 'Device model is required.');
  const fault = requireText(input.fault, 'Fault description is required.');
  const isSoftware = input.job_type === 'software' || input.job_type === 'both';

  const jobId = crypto.randomUUID();
  let objectKey: string | null = null;
  let photoPath: string | null = null;

  if (photo) {
    objectKey = `${user.id}/${jobId}.jpg`;
    photoPath = `${JOB_PHOTOS_BUCKET}/${objectKey}`;
    const { error: uploadError } = await supabase.storage
      .from(JOB_PHOTOS_BUCKET)
      .upload(objectKey, photo.blob, { contentType: 'image/jpeg', upsert: false });

    if (uploadError) {
      throw new Error(`Photo upload failed: ${uploadError.message}`);
    }
  }

  const row = {
    id: jobId,
    owner_id: user.id,
    customer_name: customerName,
    customer_phone: customerPhone,
    device_model: deviceModel,
    photo_path: photoPath,
    photo_sha256: photo?.sha256 ?? null,
    accessories: input.accessories.trim() || null,
    fault,
    job_type: input.job_type,
    data_to_keep: isSoftware ? input.data_to_keep.trim() || null : null,
    backup_status: isSoftware ? input.backup_status || 'not_started' : null,
    status: 'waiting',
    due_date: input.due_date.trim() || null,
    price_ngn: nonNegativeInt(input.price_ngn),
    deposit_ngn: nonNegativeInt(input.deposit_ngn),
    collected_at: null,
  };

  const { data, error } = await supabase.from('jobs').insert(row).select('*').single();

  if (error) {
    if (objectKey) {
      await supabase.storage.from(JOB_PHOTOS_BUCKET).remove([objectKey]);
    }
    throw new Error(error.message);
  }

  return data as Job;
}

/** Next step in the repair workflow; null when the job is already collected. */
export const NEXT_JOB_STATUS: Record<JobStatus, JobStatus | null> = {
  waiting: 'fixing',
  fixing: 'waiting_for_part',
  waiting_for_part: 'ready',
  ready: 'collected',
  collected: null,
};

export function getNextJobStatus(status: JobStatus): JobStatus | null {
  return NEXT_JOB_STATUS[status];
}

/** List the signed-in owner's jobs, newest first. */
export async function listJobs(): Promise<Job[]> {
  const supabase = requireSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = userData.user;
  if (!user) throw new Error('You must be signed in.');

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('owner_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data as Job[] | null) ?? [];
}

/** Advance one job to a new status; sets collected_at when it becomes collected. */
export async function updateJobStatus(jobId: string, nextStatus: JobStatus): Promise<Job> {
  const supabase = requireSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = userData.user;
  if (!user) throw new Error('You must be signed in.');

  const { data, error } = await supabase
    .from('jobs')
    .update({
      status: nextStatus,
      collected_at: nextStatus === 'collected' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .eq('owner_id', user.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as Job;
}

/** Convert stored photo_path (job-photos/{owner_id}/{job_id}.jpg) to the bucket object key. */
export function photoObjectKey(photoPath: string): string {
  const prefix = `${JOB_PHOTOS_BUCKET}/`;
  return photoPath.startsWith(prefix) ? photoPath.slice(prefix.length) : photoPath;
}

/** Delete a job row for the signed-in owner, then remove its Storage photo. */
export async function deleteJob(job: Pick<Job, 'id' | 'photo_path'>): Promise<void> {
  const supabase = requireSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = userData.user;
  if (!user) throw new Error('You must be signed in.');

  const { error } = await supabase
    .from('jobs')
    .delete()
    .eq('id', job.id)
    .eq('owner_id', user.id);

  if (error) throw new Error(error.message);

  if (job.photo_path) {
    const { error: removeError } = await supabase.storage
      .from(JOB_PHOTOS_BUCKET)
      .remove([photoObjectKey(job.photo_path)]);
    if (removeError) {
      throw new Error(`Job deleted, but photo cleanup failed: ${removeError.message}`);
    }
  }
}
