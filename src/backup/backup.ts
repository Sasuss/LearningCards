import { BlobReader, BlobWriter, TextReader, TextWriter, ZipWriter, type Entry, type FileEntry } from '@zip.js/zip.js';
import { db, type Card, type Deck, type Media, type Review, type SrsRecord } from '../db/schema';
import { getSettings, updateSettings, type Settings } from '../db/settings';
import { wipeAllData } from '../db/repo';
import { extOf } from '../import/media';
import { openZip } from '../import/sources/zip';
import { BACKUP_MANIFEST_NAME, DECK_MANIFEST_NAME, type DeckManifest } from '../import/types';

const EXT_BY_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function extFor(media: Pick<Media, 'fileName' | 'mimeType'>): string {
  return extOf(media.fileName) || EXT_BY_MIME[media.mimeType] || 'bin';
}

export function safeFileName(name: string, fallback = 'card'): string {
  const clean = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120);
  return clean || fallback;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type ProgressFn = (done: number, total: number) => void;

// --- Deck export ---------------------------------------------------------

/** A zip of the deck's media named by card title, plus a manifest; importable by anyone. */
export async function exportDeck(deckId: string, onProgress?: ProgressFn): Promise<{ blob: Blob; filename: string }> {
  const deck = await db.decks.get(deckId);
  if (!deck) throw new Error('deck not found');
  const cards = await db.cards.where('deckId').equals(deckId).sortBy('order');
  const folder = safeFileName(deck.name, 'deck');
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  const manifest: DeckManifest = { format: 'learning-cards-deck', version: 1, name: deck.name, group: deck.group, cards: [] };
  const used = new Set<string>();

  for (const [i, card] of cards.entries()) {
    const media = card.mediaId ? await db.media.get(card.mediaId) : undefined;
    if (media) {
      const base = safeFileName(card.front);
      const ext = extFor(media);
      let name = `${base}.${ext}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).${ext}`;
      used.add(name.toLowerCase());
      // Media is already compressed; storing is much faster than deflating.
      await writer.add(`${folder}/${name}`, new BlobReader(media.blob), { level: 0 });
      manifest.cards.push({ file: name, front: card.front, back: card.back, notes: card.notes });
    } else {
      manifest.cards.push({ front: card.front, back: card.back, notes: card.notes });
    }
    onProgress?.(i + 1, cards.length);
  }
  await writer.add(`${folder}/${DECK_MANIFEST_NAME}`, new TextReader(JSON.stringify(manifest, null, 2)));
  return { blob: await writer.close(), filename: `${folder}.zip` };
}

// --- Full backup ---------------------------------------------------------

interface BackupData {
  format: 'learning-cards-backup';
  version: 1;
  exportedAt: number;
  decks: Deck[];
  cards: Card[];
  srs: SrsRecord[];
  reviews: Review[];
  settings: Settings;
  media: (Omit<Media, 'blob'> & { path: string })[];
}

export async function exportBackup(onProgress?: ProgressFn): Promise<{ blob: Blob; filename: string }> {
  const [decks, cards, srs, reviews, settings] = await Promise.all([
    db.decks.toArray(),
    db.cards.toArray(),
    db.srs.toArray(),
    db.reviews.toArray(),
    getSettings(),
  ]);
  const mediaIds = (await db.media.toCollection().primaryKeys()) as string[];
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  const mediaMeta: BackupData['media'] = [];

  for (const [i, id] of mediaIds.entries()) {
    const m = await db.media.get(id);
    if (!m) continue;
    const path = `media/${id}.${extFor(m)}`;
    await writer.add(path, new BlobReader(m.blob), { level: 0 });
    mediaMeta.push({ id: m.id, mimeType: m.mimeType, size: m.size, fileName: m.fileName, path });
    onProgress?.(i + 1, mediaIds.length);
  }

  const data: BackupData = {
    format: 'learning-cards-backup',
    version: 1,
    exportedAt: Date.now(),
    decks,
    cards,
    srs,
    reviews,
    settings,
    media: mediaMeta,
  };
  await writer.add(BACKUP_MANIFEST_NAME, new TextReader(JSON.stringify(data)));
  const date = new Date().toISOString().slice(0, 10);
  return { blob: await writer.close(), filename: `learning-cards-backup-${date}.zip` };
}

export interface RestoreResult {
  decks: number;
  cards: number;
  media: number;
}

const isFile = (e: Entry): e is FileEntry => !e.directory;

/**
 * Restores a backup zip. "replace" wipes everything first; "merge" adds/updates by id and
 * keeps existing data (reviews are de-duplicated by card + time).
 */
export async function restoreBackup(file: Blob, mode: 'merge' | 'replace', onProgress?: ProgressFn): Promise<RestoreResult> {
  const reader = openZip(file);
  const entries = (await reader.getEntries()).filter(isFile);
  const byPath = new Map(entries.map((e) => [e.filename, e]));
  const manifestEntry = entries.find((e) => e.filename.split('/').pop() === BACKUP_MANIFEST_NAME);
  if (!manifestEntry) throw new Error('not-a-backup');
  const data = JSON.parse(await manifestEntry.getData(new TextWriter())) as BackupData;
  if (data.format !== 'learning-cards-backup') throw new Error('not-a-backup');
  const prefix = manifestEntry.filename.slice(0, -BACKUP_MANIFEST_NAME.length);

  if (mode === 'replace') await wipeAllData();

  let mediaCount = 0;
  for (const [i, m] of data.media.entries()) {
    const entry = byPath.get(prefix + m.path);
    if (entry && (mode === 'replace' || !(await db.media.get(m.id)))) {
      const blob = await entry.getData(new BlobWriter(m.mimeType));
      await db.media.put({ id: m.id, blob, mimeType: m.mimeType, size: blob.size, fileName: m.fileName });
      mediaCount++;
    }
    onProgress?.(i + 1, data.media.length);
  }

  await db.transaction('rw', [db.decks, db.cards, db.srs, db.reviews], async () => {
    await db.decks.bulkPut(data.decks);
    await db.cards.bulkPut(data.cards);
    await db.srs.bulkPut(data.srs);
    const strip = (r: Review): Review => {
      const { id: _id, ...rest } = r;
      return rest;
    };
    if (mode === 'replace') {
      await db.reviews.bulkAdd(data.reviews.map(strip));
    } else {
      const existing = new Set((await db.reviews.toArray()).map((r) => `${r.cardId}|${r.at}`));
      await db.reviews.bulkAdd(data.reviews.filter((r) => !existing.has(`${r.cardId}|${r.at}`)).map(strip));
    }
  });

  if (mode === 'replace' && data.settings) {
    const { googleApiKey: _removed, ...rest } = data.settings as Settings & { googleApiKey?: string };
    await updateSettings(rest);
  }

  await reader.close();
  return { decks: data.decks.length, cards: data.cards.length, media: mediaCount };
}
