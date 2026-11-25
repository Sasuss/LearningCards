import { db, uid, type Card, type Deck, type DeckSource, type MediaKind } from './schema';
import { mediaKindOf, mimeFor } from '../import/media';

export async function createDeck(name: string, source: DeckSource, group?: string): Promise<Deck> {
  const now = Date.now();
  const deck: Deck = { id: uid(), name: name.trim() || 'Deck', group: group?.trim() || undefined, source, createdAt: now, updatedAt: now };
  await db.decks.add(deck);
  return deck;
}

export async function updateDeck(id: string, patch: Partial<Pick<Deck, 'name' | 'group'>>): Promise<void> {
  await db.decks.update(id, { ...patch, group: patch.group?.trim() || undefined, updatedAt: Date.now() });
}

/** Deletes a deck with its cards, media and schedules. Review history is kept so streaks survive. */
export async function deleteDeck(id: string): Promise<void> {
  await db.transaction('rw', [db.decks, db.cards, db.media, db.thumbs, db.srs], async () => {
    const cards = await db.cards.where('deckId').equals(id).toArray();
    const mediaIds = cards.map((c) => c.mediaId).filter((m): m is string => !!m);
    await db.media.bulkDelete(mediaIds);
    await db.thumbs.bulkDelete(mediaIds);
    await db.srs.where('deckId').equals(id).delete();
    await db.cards.where('deckId').equals(id).delete();
    await db.decks.delete(id);
  });
}

export async function nextOrder(deckId: string): Promise<number> {
  const last = await db.cards.where('[deckId+order]').between([deckId, -Infinity], [deckId, Infinity]).last();
  return (last?.order ?? -1) + 1;
}

export async function storeMedia(blob: Blob, fileName: string): Promise<{ id: string; kind: MediaKind; mimeType: string }> {
  const mimeType = mimeFor(fileName, blob.type);
  const kind = mediaKindOf(fileName, mimeType);
  if (!kind) throw new Error('unsupported-media');
  const typed = blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });
  const id = uid();
  await db.media.add({ id, blob: typed, mimeType, size: typed.size, fileName });
  return { id, kind, mimeType };
}

export async function deleteMedia(id: string | undefined): Promise<void> {
  if (!id) return;
  await db.media.delete(id);
  await db.thumbs.delete(id);
}

export interface NewCardInput {
  deckId: string;
  front: string;
  back?: string;
  notes?: string;
  file?: File | null;
}

export async function addCard(input: NewCardInput): Promise<Card> {
  const now = Date.now();
  const media = input.file ? await storeMedia(input.file, input.file.name) : null;
  const card: Card = {
    id: uid(),
    deckId: input.deckId,
    front: input.front.trim(),
    back: input.back?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    mediaId: media?.id,
    mediaKind: media?.kind,
    fileName: input.file?.name,
    order: await nextOrder(input.deckId),
    suspended: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.cards.add(card);
  await db.decks.update(input.deckId, { updatedAt: now });
  return card;
}

export async function updateCard(
  id: string,
  patch: Partial<Pick<Card, 'front' | 'back' | 'notes' | 'suspended'>>,
): Promise<void> {
  const clean: Partial<Card> = { ...patch, updatedAt: Date.now() };
  if (patch.front !== undefined) clean.front = patch.front.trim();
  if ('back' in patch) clean.back = patch.back?.trim() || undefined;
  if ('notes' in patch) clean.notes = patch.notes?.trim() || undefined;
  await db.cards.update(id, clean);
}

export async function replaceCardMedia(id: string, file: File | null): Promise<void> {
  const card = await db.cards.get(id);
  if (!card) return;
  const media = file ? await storeMedia(file, file.name) : null;
  await deleteMedia(card.mediaId);
  await db.cards.update(id, {
    mediaId: media?.id,
    mediaKind: media?.kind,
    fileName: file?.name,
    updatedAt: Date.now(),
  });
}

export async function moveCard(id: string, deckId: string): Promise<void> {
  const order = await nextOrder(deckId);
  await db.transaction('rw', db.cards, db.srs, async () => {
    await db.cards.update(id, { deckId, order, updatedAt: Date.now() });
    await db.srs.where('cardId').equals(id).modify({ deckId });
  });
}

export async function deleteCard(id: string): Promise<void> {
  await db.transaction('rw', [db.cards, db.media, db.thumbs, db.srs], async () => {
    const card = await db.cards.get(id);
    if (!card) return;
    await deleteMedia(card.mediaId);
    await db.srs.where('cardId').equals(id).delete();
    await db.cards.delete(id);
  });
}

/** Clears the schedule of every card in a deck so it is studied as new again. */
export async function resetDeckProgress(deckId: string): Promise<void> {
  await db.srs.where('deckId').equals(deckId).delete();
}

export async function wipeAllData(): Promise<void> {
  await db.transaction('rw', [db.decks, db.cards, db.media, db.thumbs, db.srs, db.reviews], async () => {
    await Promise.all([db.decks.clear(), db.cards.clear(), db.media.clear(), db.thumbs.clear(), db.srs.clear(), db.reviews.clear()]);
  });
}
