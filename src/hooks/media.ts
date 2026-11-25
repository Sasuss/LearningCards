import { useEffect, useState } from 'react';
import { db, type MediaKind } from '../db/schema';

export interface LoadedMedia {
  url: string;
  mimeType: string;
}

/** Object URL for a stored media blob; revoked when the id changes or the component unmounts. */
export function useMediaUrl(mediaId: string | undefined): LoadedMedia | null | undefined {
  const [state, setState] = useState<LoadedMedia | null | undefined>(undefined);
  useEffect(() => {
    if (!mediaId) {
      setState(null);
      return;
    }
    let url: string | undefined;
    let cancelled = false;
    setState(undefined);
    db.media.get(mediaId).then((m) => {
      if (cancelled) return;
      if (!m) return setState(null);
      url = URL.createObjectURL(m.blob);
      setState({ url, mimeType: m.mimeType });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [mediaId]);
  return state;
}

// --- Thumbnails ----------------------------------------------------------

const THUMB_WIDTH = 320;

function canvasToBlob(source: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(1, THUMB_WIDTH / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
}

function waitFor(el: HTMLElement, event: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    el.addEventListener(event, () => (clearTimeout(timer), resolve()), { once: true });
    el.addEventListener('error', () => (clearTimeout(timer), reject(new Error('media error'))), { once: true });
  });
}

async function makeThumb(blob: Blob, kind: MediaKind): Promise<Blob | null> {
  const url = URL.createObjectURL(blob);
  try {
    if (kind === 'image') {
      const img = new Image();
      img.src = url;
      await img.decode();
      return await canvasToBlob(img, img.naturalWidth, img.naturalHeight);
    }
    if (kind === 'video') {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      await waitFor(video, 'loadeddata', 10_000);
      // 40% in usually shows the sign itself rather than the resting pose.
      const d = Number.isFinite(video.duration) ? video.duration : 0;
      if (d > 0.2) {
        video.currentTime = d * 0.4;
        await waitFor(video, 'seeked', 5_000).catch(() => undefined);
      }
      return await canvasToBlob(video, video.videoWidth, video.videoHeight);
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Thumbnails are generated one at a time so a big deck doesn't decode 200 videos at once.
let chain: Promise<unknown> = Promise.resolve();
const pending = new Map<string, Promise<Blob | null>>();

function ensureThumb(mediaId: string, kind: MediaKind): Promise<Blob | null> {
  const existing = pending.get(mediaId);
  if (existing) return existing;
  const job = chain.then(async () => {
    const cached = await db.thumbs.get(mediaId);
    if (cached) return cached.blob;
    const media = await db.media.get(mediaId);
    if (!media) return null;
    const thumb = await makeThumb(media.blob, kind);
    if (thumb) await db.thumbs.put({ id: mediaId, blob: thumb });
    return thumb;
  });
  chain = job.catch(() => undefined);
  pending.set(mediaId, job);
  job.finally(() => pending.delete(mediaId));
  return job;
}

/** Thumbnail URL for a card's media, generated lazily once `visible` is true. */
export function useThumbnail(mediaId: string | undefined, kind: MediaKind | undefined, visible: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!mediaId || !kind || kind === 'audio' || !visible) return;
    let objectUrl: string | undefined;
    let cancelled = false;
    db.thumbs
      .get(mediaId)
      .then((t) => t?.blob ?? ensureThumb(mediaId, kind))
      .then((blob) => {
        if (cancelled || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId, kind, visible]);
  return url;
}
