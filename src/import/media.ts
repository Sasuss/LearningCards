import type { MediaKind } from '../db/schema';

const MIME_BY_EXT: Record<string, string> = {
  // video
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  // audio
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  // images
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

export function extOf(name: string): string {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function mimeFor(name: string, given?: string): string {
  if (given && given !== 'application/octet-stream') return given;
  return MIME_BY_EXT[extOf(name)] ?? 'application/octet-stream';
}

export function mediaKindOf(name: string, mime?: string): MediaKind | null {
  const m = mimeFor(name, mime);
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('image/') && m !== 'image/svg+xml') return 'image';
  return null;
}

const JUNK_NAMES = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);

/** System and hidden files that should be ignored silently (not reported as skipped). */
export function isJunkPath(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  if (parts.some((p) => p === '__MACOSX' || p.startsWith('.'))) return true;
  const last = parts[parts.length - 1]?.toLowerCase() ?? '';
  return JUNK_NAMES.has(last);
}

/** Whether this browser reports it can play the media type ('' means no). */
export function canPlay(kind: MediaKind, mime: string): boolean {
  if (kind === 'image') return true;
  if (typeof document === 'undefined') return true;
  const el = document.createElement(kind);
  // QuickTime is often H.264 inside and plays fine as mp4 in Chromium.
  const probe = mime === 'video/quicktime' ? ['video/quicktime', 'video/mp4'] : [mime];
  return probe.some((m) => el.canPlayType(m) !== '');
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
