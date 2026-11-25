import { getSettings, normalizeStudyConfig, updateSettings, type CardSubset } from '../db/settings';

/** Saves a practice config for these decks (keeping the preferred direction) so /study can start it. */
export async function preparePractice(deckIds: string[], subset: CardSubset): Promise<void> {
  const last = (await getSettings()).lastStudy;
  const direction = last ? normalizeStudyConfig(last).direction : 'forward';
  await updateSettings({ lastStudy: { deckIds, mode: 'practice', direction, shuffle: true, limit: 0, subset } });
}
