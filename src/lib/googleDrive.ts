/**
 * Minimal Google Drive client for FixBook backup.
 * Uses Google Identity Services (GIS) token flow with the drive.file scope only.
 * The client ID comes from VITE_GOOGLE_CLIENT_ID; no secrets live in the app.
 */

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const DEFAULT_BACKUP_FILENAME = 'fixbook-backup-v1.json';
const TOKEN_EXPIRY_MARGIN_MS = 60_000;

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }): GoogleTokenClient;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2;
      };
    };
  }
}

export interface DriveFile {
  id: string;
  name?: string;
  modifiedTime?: string;
}

export function getGoogleClientId(): string {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
}

export function isDriveBackupEnabled(): boolean {
  return import.meta.env.VITE_ENABLE_DRIVE_BACKUP !== 'false';
}

/** The single archive file name in Google Drive (default fixbook-backup-v1.json). */
export function getBackupFileName(): string {
  return import.meta.env.VITE_GOOGLE_DRIVE_BACKUP_FILENAME?.trim() || DEFAULT_BACKUP_FILENAME;
}

/** True when Drive backup is switched on and a client ID is set. */
export function isDriveConfigured(): boolean {
  return isDriveBackupEnabled() && getGoogleClientId().length > 0;
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.gis = 'true';
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Could not load Google sign-in. Check your network and try again.'));
    document.head.appendChild(script);
  }).catch((err: unknown) => {
    gisLoadPromise = null;
    throw err;
  });

  return gisLoadPromise;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

/** Forget the in-memory Drive access token (for example after a 401). */
export function clearDriveToken(): void {
  cachedToken = null;
}

/**
 * Ask for a Drive access token with the drive.file scope.
 * Shows Google consent on first use. Reuses a valid in-memory token after that.
 */
export async function getDriveAccessToken(): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('Google Drive is not set up. Set VITE_GOOGLE_CLIENT_ID.');
  }
  if (!isDriveBackupEnabled()) {
    throw new Error('Google Drive backup is turned off.');
  }
  if (cachedToken && Date.now() < cachedToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS) {
    return cachedToken.token;
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google sign-in did not load. Check your network and try again.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          const reason =
            response.error === 'access_denied'
              ? 'Google Drive access was not granted.'
              : response.error_description ||
                response.error ||
                'Google sign-in failed. Try again.';
          reject(new Error(reason));
          return;
        }
        const expiresInRaw = Number(response.expires_in ?? 3600);
        const expiresIn = Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;
        cachedToken = {
          token: response.access_token,
          expiresAt: Date.now() + expiresIn * 1000,
        };
        resolve(response.access_token);
      },
      error_callback: (error) => {
        reject(new Error(error.message || 'Google sign-in was closed. Try again.'));
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function driveError(response: Response): Promise<Error> {
  let detail = response.statusText || `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { error?: { message?: string } | string };
    const message = typeof body.error === 'string' ? body.error : body.error?.message;
    if (message) detail = message;
  } catch {
    // Keep the HTTP status text when the body is not JSON.
  }
  if (response.status === 401) {
    clearDriveToken();
    return new Error('Google Drive session expired. Try again.');
  }
  return new Error(`Google Drive request failed: ${detail}`);
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Find the app's backup file by exact name in My Drive, newest first. */
export async function findBackupFile(token: string, fileName: string): Promise<DriveFile | null> {
  const q = `name = '${escapeQueryValue(fileName)}' and trashed = false`;
  const params = new URLSearchParams({
    spaces: 'drive',
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '10',
  });
  const response = await fetch(`${DRIVE_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw await driveError(response);

  const body = (await response.json()) as { files?: DriveFile[] };
  return body.files?.[0] ?? null;
}

async function createBackupFile(
  token: string,
  fileName: string,
  content: string,
): Promise<DriveFile> {
  const boundary = `fixbook-backup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({ name: fileName, mimeType: 'application/json' });
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const response = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=${encodeURIComponent('id,name,modifiedTime')}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!response.ok) throw await driveError(response);
  return (await response.json()) as DriveFile;
}

async function updateBackupFile(
  token: string,
  fileId: string,
  content: string,
): Promise<DriveFile> {
  const response = await fetch(
    `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent('id,name,modifiedTime')}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: content,
    },
  );
  if (!response.ok) throw await driveError(response);
  return (await response.json()) as DriveFile;
}

/**
 * Upload the archive. Updates the existing backup file when present,
 * otherwise creates it, so Drive always holds one archive file.
 */
export async function uploadBackupFile(
  token: string,
  fileName: string,
  content: string,
): Promise<{ file: DriveFile; action: 'created' | 'updated' }> {
  const existing = await findBackupFile(token, fileName);
  if (existing) {
    const file = await updateBackupFile(token, existing.id, content);
    return { file, action: 'updated' };
  }
  const file = await createBackupFile(token, fileName, content);
  return { file, action: 'created' };
}

/** Download the text content of a Drive file. */
export async function downloadBackupFile(token: string, fileId: string): Promise<string> {
  const response = await fetch(`${DRIVE_API}/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw await driveError(response);
  return response.text();
}
