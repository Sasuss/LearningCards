import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './schema';

export type DirectionChoice = 'forward' | 'reverse' | 'both';

export interface StudyConfig {
  deckIds: string[];
  mode: 'review' | 'practice';
  direction: DirectionChoice;
  shuffle: boolean;
  /** 0 = no limit */
  limit: number;
  /** Practice only: which cards to drill. */
  subset: CardSubset;
}

/** all = every card; missed = missed in the last practice; problem = often missed (see stats/problems.ts). */
export type CardSubset = 'all' | 'missed' | 'problem';

/** Older saved configs had `missedOnly: boolean` instead of `subset`. */
export function normalizeStudyConfig(c: StudyConfig & { missedOnly?: boolean }): StudyConfig {
  const { missedOnly, ...rest } = c;
  return { ...rest, subset: c.subset ?? (missedOnly ? 'missed' : 'all') };
}

/** Study preferences (synced into backups). Language and theme are per-device, see src/ui/prefs.ts. */
export interface Settings {
  /** Cards per day needed for the day to count toward the streak. */
  dailyGoal: number;
  newPerDay: number;
  maxReviewsPerDay: number;
  /** Hour at which a new study day begins (late-night study counts for the previous day). */
  dayStartHour: number;
  newCardOrder: 'deck' | 'random';
  autoplay: boolean;
  loop: boolean;
  muted: boolean;
  playbackRate: number;
  lastStudy: StudyConfig | null;
}

export const DEFAULT_SETTINGS: Settings = {
  dailyGoal: 10,
  newPerDay: 20,
  maxReviewsPerDay: 200,
  dayStartHour: 4,
  newCardOrder: 'deck',
  autoplay: true,
  loop: true,
  muted: true,
  playbackRate: 1,
  lastStudy: null,
};

const SETTINGS_KEY = 'settings';

export async function getSettings(): Promise<Settings> {
  const row = await db.settings.get(SETTINGS_KEY);
  // googleApiKey belonged to the removed Google Drive import; drop it from old saved settings.
  const { googleApiKey: _removed, ...stored } = (row?.value as Partial<Settings> & { googleApiKey?: string }) ?? {};
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const next = { ...(await getSettings()), ...patch };
    await db.settings.put({ key: SETTINGS_KEY, value: next });
    return next;
  });
}

/** Reactive settings; returns defaults until the first read completes. */
export function useSettings(): Settings {
  return useLiveQuery(getSettings, [], DEFAULT_SETTINGS);
}

/** Reactive settings; `undefined` until loaded (for code that must not act on defaults). */
export function useLoadedSettings(): Settings | undefined {
  return useLiveQuery(getSettings, []);
}
