import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { compressImageFile, dataUrlToBlob, type CompressedImage } from '../lib/image';
import { formatNaira, parseNairaInput } from '../lib/money';
import {
  assertNoPasswordFields,
  containsPasswordLikeValue,
  createJob,
} from '../services/jobs';
import {
  BACKUP_STATUS_LABELS,
  JOB_TYPE_LABELS,
  jobBalance,
  type BackupStatus,
  type Job,
  type JobType,
} from '../types/fixbook';

const DRAFT_KEY = 'fixbook:new-job-draft:v1';

interface DraftFields {
  customer_name: string;
  customer_phone: string;
  device_model: string;
  accessories: string;
  fault: string;
  job_type: JobType;
  data_to_keep: string;
  backup_status: BackupStatus;
  due_date: string;
  price_ngn: string;
  deposit_ngn: string;
}

interface DraftPhoto {
  dataUrl: string;
  sha256: string;
  width: number;
  height: number;
}

interface JobDraft {
  version: 1;
  savedAt: string;
  fields: DraftFields;
  photo: DraftPhoto | null;
}

const EMPTY_FIELDS: DraftFields = {
  customer_name: '',
  customer_phone: '',
  device_model: '',
  accessories: '',
  fault: '',
  job_type: 'hardware',
  data_to_keep: '',
  backup_status: 'not_started',
  due_date: '',
  price_ngn: '',
  deposit_ngn: '',
};

function loadDraft(): JobDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JobDraft>;
    if (parsed.version !== 1 || !parsed.fields || typeof parsed.fields !== 'object') {
      return null;
    }
    const fields: DraftFields = { ...EMPTY_FIELDS, ...parsed.fields };
    const rawPhoto = parsed.photo;
    const photo: DraftPhoto | null =
      rawPhoto &&
      typeof rawPhoto.dataUrl === 'string' &&
      rawPhoto.dataUrl.startsWith('data:image/') &&
      typeof rawPhoto.sha256 === 'string'
        ? {
            dataUrl: rawPhoto.dataUrl,
            sha256: rawPhoto.sha256,
            width: Number(rawPhoto.width) || 0,
            height: Number(rawPhoto.height) || 0,
          }
        : null;
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      fields,
      photo,
    };
  } catch {
    return null;
  }
}

function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // storage may be unavailable (private mode); ignore
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

interface JobFormModalProps {
  onClose: () => void;
  onSaved?: (job: Job) => void;
}

export default function JobFormModal({ onClose, onSaved }: JobFormModalProps) {
  const [initialDraft] = useState<JobDraft | null>(() => loadDraft());
  const [fields, setFields] = useState<DraftFields>(initialDraft?.fields ?? EMPTY_FIELDS);
  const [photo, setPhoto] = useState<CompressedImage | null>(() =>
    initialDraft?.photo
      ? {
          blob: dataUrlToBlob(initialDraft.photo.dataUrl),
          dataUrl: initialDraft.photo.dataUrl,
          sha256: initialDraft.photo.sha256,
          width: initialDraft.photo.width,
          height: initialDraft.photo.height,
        }
      : null,
  );
  const [draftRestored, setDraftRestored] = useState(Boolean(initialDraft));
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSoftware = fields.job_type === 'software' || fields.job_type === 'both';
  const price = parseNairaInput(fields.price_ngn);
  const deposit = parseNairaInput(fields.deposit_ngn);
  const balance = jobBalance({ price_ngn: price, deposit_ngn: deposit });

  // Auto-save draft locally so poor network does not lose a 60-second intake.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const freeText = [
        fields.customer_name,
        fields.customer_phone,
        fields.device_model,
        fields.accessories,
        fields.fault,
        fields.data_to_keep,
      ];
      // Never persist password/PIN-like text to local storage.
      if (freeText.some(containsPasswordLikeValue)) {
        clearDraft();
        return;
      }

      const hasContent =
        freeText.some((value) => value.trim() !== '') ||
        fields.due_date.trim() !== '' ||
        fields.price_ngn.trim() !== '' ||
        fields.deposit_ngn.trim() !== '' ||
        fields.job_type !== 'hardware' ||
        photo !== null;

      if (!hasContent) {
        clearDraft();
        return;
      }

      const draft: JobDraft = {
        version: 1,
        savedAt: new Date().toISOString(),
        fields,
        photo: photo
          ? {
              dataUrl: photo.dataUrl,
              sha256: photo.sha256,
              width: photo.width,
              height: photo.height,
            }
          : null,
      };
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // storage may be full or unavailable; the form still works in memory
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [fields, photo]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function updateField<K extends keyof DraftFields>(key: K, value: DraftFields[K]): void {
    setFields((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  function handleDiscardDraft(): void {
    clearDraft();
    setFields(EMPTY_FIELDS);
    setPhoto(null);
    setDraftRestored(false);
    setError(null);
  }

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file);
      setPhoto(compressed);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCompressing(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (!fields.customer_name.trim()) {
      setError('Customer name is required.');
      return;
    }
    if (!fields.customer_phone.trim()) {
      setError('Customer phone is required.');
      return;
    }
    if (!fields.device_model.trim()) {
      setError('Device model is required.');
      return;
    }
    if (!fields.fault.trim()) {
      setError('Fault description is required.');
      return;
    }

    const input = {
      customer_name: fields.customer_name,
      customer_phone: fields.customer_phone,
      device_model: fields.device_model,
      accessories: fields.accessories,
      fault: fields.fault,
      job_type: fields.job_type,
      data_to_keep: isSoftware ? fields.data_to_keep : '',
      backup_status: fields.backup_status,
      due_date: fields.due_date,
      price_ngn: price,
      deposit_ngn: deposit,
    };

    try {
      assertNoPasswordFields(input as unknown as Record<string, unknown>);
    } catch (err) {
      setError(errorMessage(err));
      return;
    }

    setSaving(true);
    try {
      const job = await createJob(input, photo);
      clearDraft();
      onSaved?.(job);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" role="presentation">
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="new-job-title">
        <div className="modal-header">
          <h2 id="new-job-title">New Job</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close New Job form">
            ✕
          </button>
        </div>

        <form className="form" onSubmit={(event) => void handleSubmit(event)}>
          {draftRestored ? (
            <div className="draft-banner" role="status">
              <span>Draft restored from this device.</span>
              <button type="button" className="link-btn" onClick={handleDiscardDraft}>
                Discard draft
              </button>
            </div>
          ) : null}

          <p className="password-guard">
            Do not enter device passwords or PINs. FixBook never stores them.
          </p>

          <div className="field">
            <label htmlFor="job-customer-name">Customer name</label>
            <input
              id="job-customer-name"
              name="customer_name"
              type="text"
              autoComplete="off"
              required
              value={fields.customer_name}
              onChange={(event) => updateField('customer_name', event.target.value)}
              placeholder="e.g. Ngozi Okafor"
            />
          </div>

          <div className="field">
            <label htmlFor="job-customer-phone">Customer phone</label>
            <input
              id="job-customer-phone"
              name="customer_phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              required
              value={fields.customer_phone}
              onChange={(event) => updateField('customer_phone', event.target.value)}
              placeholder="e.g. 0803 123 4567"
            />
          </div>

          <div className="field">
            <label htmlFor="job-device-model">Device model</label>
            <input
              id="job-device-model"
              name="device_model"
              type="text"
              autoComplete="off"
              required
              value={fields.device_model}
              onChange={(event) => updateField('device_model', event.target.value)}
              placeholder="e.g. iPhone 12, HP Pavilion 15"
            />
          </div>

          <div className="field">
            <label htmlFor="job-fault">Fault</label>
            <textarea
              id="job-fault"
              name="fault"
              rows={3}
              required
              value={fields.fault}
              onChange={(event) => updateField('fault', event.target.value)}
              placeholder="What is wrong with the device?"
            />
          </div>

          <div className="field">
            <label htmlFor="job-accessories">Accessories</label>
            <input
              id="job-accessories"
              name="accessories"
              type="text"
              value={fields.accessories}
              onChange={(event) => updateField('accessories', event.target.value)}
              placeholder="e.g. Charger, SIM tray, case"
            />
          </div>

          <div className="field">
            <label htmlFor="job-photo">Drop-off photo</label>
            <input
              id="job-photo"
              name="photo"
              type="file"
              accept="image/*"
              onChange={(event) => void handlePhotoChange(event)}
            />
            <p className="field-hint">Photos are resized to 1024px wide and saved as JPEG.</p>
            {compressing ? <p className="field-hint">Compressing photo…</p> : null}
            {photo ? (
              <div className="photo-preview">
                <img src={photo.dataUrl} alt="Drop-off condition preview" />
                <div className="photo-meta">
                  <span>
                    {photo.width} × {photo.height} · {Math.max(1, Math.round(photo.blob.size / 1024))} KB
                  </span>
                  <button type="button" className="link-btn" onClick={() => setPhoto(null)}>
                    Remove photo
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="job-type">Job type</label>
            <select
              id="job-type"
              name="job_type"
              value={fields.job_type}
              onChange={(event) => updateField('job_type', event.target.value as JobType)}
            >
              {(Object.keys(JOB_TYPE_LABELS) as JobType[]).map((type) => (
                <option key={type} value={type}>
                  {JOB_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>

          {isSoftware ? (
            <>
              <div className="field">
                <label htmlFor="job-data-to-keep">Data to keep</label>
                <textarea
                  id="job-data-to-keep"
                  name="data_to_keep"
                  rows={2}
                  value={fields.data_to_keep}
                  onChange={(event) => updateField('data_to_keep', event.target.value)}
                  placeholder="e.g. Documents, photos, WhatsApp chats"
                />
              </div>

              <div className="field">
                <label htmlFor="job-backup-status">Backup status</label>
                <select
                  id="job-backup-status"
                  name="backup_status"
                  value={fields.backup_status}
                  onChange={(event) =>
                    updateField('backup_status', event.target.value as BackupStatus)
                  }
                >
                  {(Object.keys(BACKUP_STATUS_LABELS) as BackupStatus[]).map((status) => (
                    <option key={status} value={status}>
                      {BACKUP_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}

          <div className="field">
            <label htmlFor="job-due-date">Due date</label>
            <input
              id="job-due-date"
              name="due_date"
              type="date"
              value={fields.due_date}
              onChange={(event) => updateField('due_date', event.target.value)}
            />
          </div>

          <div className="money-row">
            <div className="field">
              <label htmlFor="job-price">Price (₦)</label>
              <input
                id="job-price"
                name="price_ngn"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={fields.price_ngn}
                onChange={(event) => updateField('price_ngn', event.target.value)}
                placeholder="0"
              />
            </div>
            <div className="field">
              <label htmlFor="job-deposit">Deposit (₦)</label>
              <input
                id="job-deposit"
                name="deposit_ngn"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={fields.deposit_ngn}
                onChange={(event) => updateField('deposit_ngn', event.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          <div className="balance-row">
            <span>Balance</span>
            <strong className="tabular">{formatNaira(balance)}</strong>
          </div>

          {error ? (
            <p className="auth-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={saving || compressing}
            >
              {saving ? 'Saving…' : 'Save job'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
