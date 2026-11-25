import { isJunkPath, mediaKindOf } from '../media';
import type { ImportItem, ScannedSource } from '../types';

const API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

/** Extracts a folder id from the usual Drive link shapes, or accepts a bare id. */
export function parseDriveFolderId(input: string): string | null {
  const s = input.trim();
  const patterns = [/\/folders\/([A-Za-z0-9_-]{10,})/, /[?&]id=([A-Za-z0-9_-]{10,})/];
  for (const p of patterns) {
    const m = s.match(p);
    if (m) return m[1];
  }
  return /^[A-Za-z0-9_-]{15,}$/.test(s) ? s : null;
}

export type DriveErrorCode = 'no-key' | 'bad-key' | 'not-found' | 'forbidden' | 'quota' | 'not-folder' | 'network';

export class DriveError extends Error {
  constructor(public code: DriveErrorCode, message?: string) {
    super(message ?? code);
  }
}

async function driveFetch(url: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new DriveError('network', (e as Error).message);
  }
  if (res.ok) return res;
  let reason = '';
  let message = '';
  try {
    const body = await res.json();
    reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? '';
    message = body?.error?.message ?? '';
  } catch {
    /* non-JSON error */
  }
  if (res.status === 404) throw new DriveError('not-found', message);
  if (/keyInvalid|API_KEY_INVALID/i.test(reason) || /API key not valid/i.test(message)) throw new DriveError('bad-key', message);
  if (res.status === 429 || /RateLimit|quota/i.test(reason)) throw new DriveError('quota', message);
  if (res.status === 400 && /key/i.test(message)) throw new DriveError('bad-key', message);
  throw new DriveError('forbidden', message || `HTTP ${res.status}`);
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
}

async function listChildren(folderId: string, key: string, signal?: AbortSignal): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, shortcutDetails)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      key,
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveFetch(`${API}/files?${params}`, signal);
    const body = (await res.json()) as { files: DriveFile[]; nextPageToken?: string };
    out.push(...(body.files ?? []));
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

async function downloadFile(
  id: string,
  key: string,
  mimeType: string,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const params = new URLSearchParams({ alt: 'media', supportsAllDrives: 'true', key });
  const res = await driveFetch(`${API}/files/${encodeURIComponent(id)}?${params}`, signal);
  if (!res.body || !onProgress) return new Blob([await res.blob()], { type: mimeType });
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    loaded += value.byteLength;
    onProgress(loaded);
  }
  return new Blob(chunks, { type: mimeType });
}

/** Lists every media file in a publicly shared Drive folder (recursively). */
export async function scanDriveFolder(link: string, key: string, signal?: AbortSignal): Promise<ScannedSource> {
  if (!key) throw new DriveError('no-key');
  const folderId = parseDriveFolderId(link);
  if (!folderId) throw new DriveError('not-found', 'invalid link');

  const metaParams = new URLSearchParams({ fields: 'id, name, mimeType', supportsAllDrives: 'true', key });
  const meta = (await (await driveFetch(`${API}/files/${folderId}?${metaParams}`, signal)).json()) as DriveFile;
  if (meta.mimeType !== FOLDER_MIME) throw new DriveError('not-folder');

  const items: ImportItem[] = [];
  const skipped: string[] = [];
  const queue: { id: string; path: string }[] = [{ id: folderId, path: '' }];
  const visited = new Set<string>();

  while (queue.length) {
    const { id, path } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const f of await listChildren(id, key, signal)) {
      const isShortcut = f.mimeType === SHORTCUT_MIME && f.shortcutDetails;
      const targetId = isShortcut ? f.shortcutDetails!.targetId : f.id;
      const mime = isShortcut ? f.shortcutDetails!.targetMimeType : f.mimeType;
      const childPath = path ? `${path}/${f.name}` : f.name;
      if (mime === FOLDER_MIME) {
        queue.push({ id: targetId, path: childPath });
        continue;
      }
      if (isJunkPath(childPath)) continue;
      if (!mediaKindOf(f.name, mime)) {
        skipped.push(childPath);
        continue;
      }
      items.push({
        path: childPath,
        size: Number(f.size ?? 0),
        mimeType: mime,
        getBlob: (onProgress) => downloadFile(targetId, key, mime, onProgress, signal),
      });
    }
  }

  return { source: 'drive', name: meta.name, items, skipped };
}
