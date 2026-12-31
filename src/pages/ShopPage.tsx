import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import fixtureJobs from '../fixtures/jobs.json';
import { getBackupFileName, isDriveConfigured } from '../lib/googleDrive';
import {
  backupToDrive,
  buildLocalArchive,
  exportArchiveFile,
  exportLocalBackup,
  parseArchive,
  restoreArchive,
  restoreFromDrive,
} from '../services/backup';
import { getShop, upsertShop } from '../services/shops';
import type { Job, Shop } from '../types/fixbook';

interface MockShop {
  name: string;
  phone: string;
  address: string;
}

type BackupAction = 'drive-backup' | 'drive-restore' | 'local-export' | 'local-import';

const MOCK_JOBS = fixtureJobs as Job[];

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

export default function ShopPage({ mockShop = null }: { mockShop?: MockShop | null }) {
  const { user } = useAuth();
  const [shop, setShop] = useState<Shop | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(!mockShop);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [backupBusy, setBackupBusy] = useState<BackupAction | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadShop = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getShop();
      setShop(data);
      setName(data?.name ?? '');
      setPhone(data?.phone ?? '');
      setAddress(data?.address ?? '');
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mockShop) return;
    void loadShop();
  }, [loadShop, mockShop]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setSaveError(null);

    if (!name.trim()) {
      setSaveError('Shop name is required.');
      return;
    }

    setSaving(true);
    try {
      const updated = await upsertShop({ name, phone, address });
      setShop(updated);
      setName(updated.name);
      setPhone(updated.phone ?? '');
      setAddress(updated.address ?? '');
      setSaved(true);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDriveBackup() {
    setBackupError(null);
    setBackupMessage(null);
    setBackupBusy('drive-backup');
    try {
      const result = await backupToDrive();
      setBackupMessage(
        `${result.action === 'created' ? 'Saved' : 'Updated'} ${result.fileName} in Google Drive (${result.jobCount} jobs, ${result.photoCount} photos).`,
      );
    } catch (err) {
      setBackupError(errorMessage(err));
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleDriveRestore() {
    setBackupError(null);
    setBackupMessage(null);
    setBackupBusy('drive-restore');
    try {
      const result = await restoreFromDrive();
      setBackupMessage(
        `Restored ${result.jobCount} jobs from Google Drive (${result.photosUploaded} new photos, ${result.photosSkipped} unchanged photos skipped).`,
      );
      void loadShop();
    } catch (err) {
      setBackupError(errorMessage(err));
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleLocalExport() {
    setBackupError(null);
    setBackupMessage(null);
    setBackupBusy('local-export');
    try {
      if (mockShop) {
        const archive = buildLocalArchive(mockShop, MOCK_JOBS);
        const fileName = exportArchiveFile(archive);
        setBackupMessage(`Exported ${fileName} (${archive.jobs.length} sample jobs).`);
      } else {
        const result = await exportLocalBackup();
        setBackupMessage(
          `Exported ${result.fileName} (${result.jobCount} jobs, ${result.photoCount} photos).`,
        );
      }
    } catch (err) {
      setBackupError(errorMessage(err));
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBackupError(null);
    setBackupMessage(null);
    setBackupBusy('local-import');
    try {
      const archive = parseArchive(await file.text());
      if (mockShop) {
        setBackupMessage(
          `Backup file is valid (${archive.jobs.length} jobs). Mock mode does not save imported jobs.`,
        );
        return;
      }
      const result = await restoreArchive(archive);
      setBackupMessage(
        `Restored ${result.jobCount} jobs (${result.photosUploaded} new photos, ${result.photosSkipped} unchanged photos skipped).`,
      );
      void loadShop();
    } catch (err) {
      setBackupError(errorMessage(err));
    } finally {
      setBackupBusy(null);
    }
  }

  const driveConfigured = isDriveConfigured();
  const backupFileName = getBackupFileName();

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Workshop</p>
          <h1>Shop</h1>
        </div>
      </header>

      {mockShop ? (
        <>
          <div className="card">
            <h2 className="shop-name">{mockShop.name}</h2>
            <dl className="shop-details">
              <div>
                <dt>Phone</dt>
                <dd>{mockShop.phone}</dd>
              </div>
              <div>
                <dt>Address</dt>
                <dd>{mockShop.address}</dd>
              </div>
            </dl>
          </div>
          <p className="empty-note">Showing sample shop details from mock data.</p>
        </>
      ) : loading ? (
        <p className="empty-note">Loading shop profile…</p>
      ) : loadError ? (
        <div className="card">
          <p className="auth-error" role="alert">
            {loadError}
          </p>
          <button type="button" className="secondary-btn" onClick={() => void loadShop()}>
            Try again
          </button>
        </div>
      ) : !user ? (
        <div className="empty-card">
          <p>Not signed in.</p>
          <p className="empty-note">Sign in to load your shop profile.</p>
        </div>
      ) : (
        <form className="card form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="field">
            <label htmlFor="shop-name">Shop name</label>
            <input
              id="shop-name"
              name="name"
              type="text"
              autoComplete="organization"
              required
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              placeholder="e.g. Ade Phone Repair"
            />
          </div>

          <div className="field">
            <label htmlFor="shop-phone">Phone</label>
            <input
              id="shop-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setSaved(false);
              }}
              placeholder="e.g. 0803 123 4567"
            />
          </div>

          <div className="field">
            <label htmlFor="shop-address">Address</label>
            <textarea
              id="shop-address"
              name="address"
              rows={3}
              autoComplete="street-address"
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                setSaved(false);
              }}
              placeholder="Shop address"
            />
          </div>

          {saveError ? (
            <p className="auth-error" role="alert">
              {saveError}
            </p>
          ) : null}
          {saved ? (
            <p className="form-success" role="status">
              Shop profile saved.
            </p>
          ) : null}

          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? 'Saving…' : 'Save shop profile'}
          </button>
          {shop ? (
            <p className="empty-note no-border">
              Last saved {new Date(shop.updated_at).toLocaleString('en-NG')}
            </p>
          ) : null}
        </form>
      )}

      <div className="card backup-card">
        <div>
          <h2 className="shop-name">Backup &amp; restore</h2>
          <p className="empty-note no-border">
            Keeps one archive file named {backupFileName} with your shop, jobs, and photos.
          </p>
        </div>

        {mockShop ? (
          <p className="backup-note">
            Mock mode: Google Drive needs sign-in mode. Local JSON export works with the sample
            jobs. Import only checks the file.
          </p>
        ) : !driveConfigured ? (
          <p className="backup-note">
            Google Drive is off. Set VITE_GOOGLE_CLIENT_ID to turn it on. Local JSON backup still
            works.
          </p>
        ) : (
          <p className="backup-note">
            Google Drive asks for access to files this app creates and opens only.
          </p>
        )}

        {!mockShop ? (
          <div className="backup-actions">
            <button
              type="button"
              className="primary-btn"
              disabled={backupBusy !== null || !driveConfigured}
              onClick={() => void handleDriveBackup()}
            >
              {backupBusy === 'drive-backup' ? 'Backing up…' : 'Backup to Drive'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              disabled={backupBusy !== null || !driveConfigured}
              onClick={() => void handleDriveRestore()}
            >
              {backupBusy === 'drive-restore' ? 'Restoring…' : 'Restore from Drive'}
            </button>
          </div>
        ) : null}

        <div className="backup-actions">
          <button
            type="button"
            className="secondary-btn"
            disabled={backupBusy !== null}
            onClick={() => void handleLocalExport()}
          >
            {backupBusy === 'local-export' ? 'Exporting…' : 'Export JSON backup'}
          </button>
          <button
            type="button"
            className="secondary-btn"
            disabled={backupBusy !== null}
            onClick={() => importInputRef.current?.click()}
          >
            {backupBusy === 'local-import' ? 'Restoring…' : 'Import JSON backup'}
          </button>
          <input
            ref={importInputRef}
            className="sr-only"
            type="file"
            accept=".json,application/json"
            aria-label="Choose a FixBook backup file"
            tabIndex={-1}
            onChange={(event) => void handleImport(event)}
          />
        </div>

        {backupError ? (
          <p className="auth-error" role="alert">
            {backupError}
          </p>
        ) : null}
        {backupMessage ? (
          <p className="form-success" role="status">
            {backupMessage}
          </p>
        ) : null}

        {!mockShop ? (
          <p className="empty-note no-border">
            Restore updates jobs by id. Photos with the same SHA-256 checksum are skipped.
          </p>
        ) : null}
      </div>
    </section>
  );
}
