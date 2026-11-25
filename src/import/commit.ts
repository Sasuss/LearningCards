import { db, uid, type Card } from '../db/schema';
import { createDeck, deleteMedia, nextOrder } from '../db/repo';
import { normalizeTitle } from './deriveTitle';
import type { ImportPlan, PlannedCard } from './types';

export type ImportTarget = { mode: 'new' } | { mode: 'merge'; deckId: string };
export type OnExisting = 'replace' | 'skip';

export interface ImportProgress {
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  current?: string;
}

export interface ImportResult {
  deckIds: string[];
  added: number;
  updated: number;
  skipped: number;
  failed: { title: string; error: string }[];
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>, signal?: AbortSignal) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) return;
      const item = items[next++];
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function commitImport(
  plan: ImportPlan,
  target: ImportTarget,
  onExisting: OnExisting,
  onProgress?: (p: ImportProgress) => void,
  signal?: AbortSignal,
): Promise<ImportResult> {
  const result: ImportResult = { deckIds: [], added: 0, updated: 0, skipped: 0, failed: [] };
  const jobs: { deckId: string; card: PlannedCard; existing?: Card; order: number }[] = [];

  for (const planned of plan.decks) {
    const cards = planned.cards.filter((c) => c.include);
    if (cards.length === 0) continue;

    let deckId: string;
    let existingByTitle = new Map<string, Card>();
    if (target.mode === 'merge') {
      deckId = target.deckId;
      const existing = await db.cards.where('deckId').equals(deckId).toArray();
      existingByTitle = new Map(existing.map((c) => [normalizeTitle(c.front), c]));
    } else {
      deckId = (await createDeck(planned.name, plan.source, planned.group)).id;
    }
    if (!result.deckIds.includes(deckId)) result.deckIds.push(deckId);

    let order = await nextOrder(deckId);
    for (const card of cards) {
      const existing = existingByTitle.get(normalizeTitle(card.title));
      if (existing && onExisting === 'skip') {
        result.skipped++;
        continue;
      }
      jobs.push({ deckId, card, existing, order: existing ? existing.order : order++ });
    }
  }

  const progress: ImportProgress = {
    done: 0,
    total: jobs.length,
    bytesDone: 0,
    bytesTotal: jobs.reduce((n, j) => n + (j.card.item?.size ?? 0), 0),
  };
  onProgress?.({ ...progress });

  await pool(
    jobs,
    3,
    async ({ deckId, card, existing, order }) => {
      let loadedForThis = 0;
      try {
        let media: { id: string; blob: Blob } | undefined;
        if (card.item) {
          progress.current = card.title;
          const raw = await card.item.getBlob((loaded) => {
            progress.bytesDone += loaded - loadedForThis;
            loadedForThis = loaded;
            onProgress?.({ ...progress });
          });
          const type = card.mimeType ?? raw.type;
          const blob = raw.type === type ? raw : new Blob([raw], { type });
          media = { id: uid(), blob };
        }

        const now = Date.now();
        await db.transaction('rw', [db.cards, db.media, db.thumbs], async () => {
          if (media && card.item) {
            await db.media.add({
              id: media.id,
              blob: media.blob,
              mimeType: media.blob.type,
              size: media.blob.size,
              fileName: card.item.path.split('/').pop() ?? card.item.path,
            });
          }
          if (existing) {
            if (media) await deleteMedia(existing.mediaId);
            await db.cards.update(existing.id, {
              ...(media ? { mediaId: media.id, mediaKind: card.kind, fileName: card.item?.path } : {}),
              ...(card.back !== undefined ? { back: card.back } : {}),
              ...(card.notes !== undefined ? { notes: card.notes } : {}),
              updatedAt: now,
            });
            result.updated++;
          } else {
            await db.cards.add({
              id: uid(),
              deckId,
              front: card.title.trim(),
              back: card.back,
              notes: card.notes,
              mediaId: media?.id,
              mediaKind: media ? card.kind : undefined,
              fileName: card.item?.path,
              order,
              suspended: 0,
              createdAt: now,
              updatedAt: now,
            });
            result.added++;
          }
        });
      } catch (e) {
        result.failed.push({ title: card.title, error: e instanceof Error ? e.message : String(e) });
      } finally {
        progress.bytesDone += (card.item?.size ?? 0) - loadedForThis;
        progress.done++;
        onProgress?.({ ...progress });
      }
    },
    signal,
  );

  const now = Date.now();
  await Promise.all(result.deckIds.map((id) => db.decks.update(id, { updatedAt: now })));
  return result;
}
