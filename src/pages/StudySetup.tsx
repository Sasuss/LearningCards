import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Play } from 'lucide-react';
import { normalizeStudyConfig, updateSettings, useLoadedSettings, type CardSubset, type DirectionChoice, type StudyConfig } from '../db/settings';
import { useLibrary } from '../hooks/data';
import { activeCardIds, missedInLastSession, problemCardIds, remainingToday } from '../study/session';
import { EmptyState, ICON, PageHeader, Segmented, Toggle } from '../components/ui';

const LIMITS = [0, 10, 20, 30, 50, 100];

function GroupCheckbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate: boolean; onChange: (v: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="flex cursor-pointer items-center gap-3 bg-sunken/60 px-4 py-2.5 text-sm font-bold tracking-wide text-muted uppercase">
      <input ref={ref} type="checkbox" className="h-4 w-4 accent-[var(--lc-pine)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function StudySetupPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const library = useLibrary();
  const settings = useLoadedSettings();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [mode, setMode] = useState<StudyConfig['mode']>('review');
  const [direction, setDirection] = useState<DirectionChoice>('forward');
  const [shuffle, setShuffle] = useState(true);
  const [limit, setLimit] = useState(0);
  const [subset, setSubset] = useState<CardSubset>('all');

  // Initialise once from the URL, else the last session, else everything.
  useEffect(() => {
    if (selected || !library || !settings) return;
    const valid = new Set(library.decks.map((d) => d.id));
    const fromUrl = (params.get('decks') ?? '').split(',').filter((id) => valid.has(id));
    const fromLast = settings.lastStudy?.deckIds.filter((id) => valid.has(id)) ?? [];
    setSelected(new Set(fromUrl.length ? fromUrl : fromLast.length ? fromLast : [...valid]));
    if (settings.lastStudy) {
      const last = normalizeStudyConfig(settings.lastStudy);
      setMode(last.mode);
      setDirection(last.direction);
      setShuffle(last.shuffle);
      setLimit(last.limit);
      setSubset(last.subset);
    }
  }, [library, settings, params, selected]);

  const ids = useMemo(() => [...(selected ?? [])], [selected]);
  const remaining = useLiveQuery(() => (settings ? remainingToday(settings) : undefined), [settings]);
  const subsets = useLiveQuery(async () => {
    const cardIds = await activeCardIds(ids);
    const [missed, problem] = await Promise.all([missedInLastSession(cardIds), problemCardIds(cardIds)]);
    return { missed: missed.size, problem: problem.size };
  }, [ids.join(',')]);

  if (!library || !settings || !selected) return null;

  if (library.decks.length === 0) {
    return (
      <EmptyState icon={<Play size={40} strokeWidth={2.2} />} title={t('setup.noDecks')}>
        <Link to="/import" className="btn-primary mt-4">
          {t('home.importVideos')}
        </Link>
      </EmptyState>
    );
  }

  const chosen = library.decks.filter((d) => selected.has(d.id));
  const due = chosen.reduce((n, d) => n + d.counts.due, 0);
  const fresh = chosen.reduce((n, d) => n + d.counts.fresh, 0);
  const total = chosen.reduce((n, d) => n + d.counts.total, 0);
  const dirFactor = direction === 'both' ? 2 : 1;

  let estimate: number;
  if (mode === 'practice') estimate = subset === 'all' ? total : (subsets?.[subset] ?? 0);
  else {
    estimate =
      Math.min(due, remaining?.reviewRemaining ?? due) + Math.min(fresh * dirFactor, remaining?.newRemaining ?? fresh, total);
  }
  if (limit > 0) estimate = Math.min(estimate, limit);

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };
  const toggleMany = (deckIds: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of deckIds) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };

  const start = async () => {
    const config: StudyConfig = { deckIds: ids, mode, direction, shuffle, limit, subset: mode === 'practice' ? subset : 'all' };
    await updateSettings({ lastStudy: config });
    navigate('/study');
  };

  return (
    <>
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft size={16} strokeWidth={2.4} />
        {t('nav.library')}
      </Link>
      <PageHeader title={t('setup.title')} />

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section aria-labelledby="pick-decks">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="pick-decks" className="text-lg font-bold">
              {t('setup.decks')}
            </h2>
            <div className="flex gap-1">
              <button className="btn-ghost btn-sm" onClick={() => toggleMany(library.decks.map((d) => d.id), true)}>
                {t('setup.all')}
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                {t('setup.none')}
              </button>
            </div>
          </div>
          <div className="panel overflow-hidden">
            {library.groups.map((g) => {
              const groupIds = g.decks.map((d) => d.id);
              const on = groupIds.filter((id) => selected.has(id)).length;
              return (
                <div key={g.name ?? '__none__'} className="border-b border-line last:border-b-0">
                  {(g.name || library.groups.length > 1) && (
                    <GroupCheckbox
                      label={g.name ?? t('home.otherDecks')}
                      checked={on === groupIds.length}
                      indeterminate={on > 0 && on < groupIds.length}
                      onChange={(v) => toggleMany(groupIds, v)}
                    />
                  )}
                  <ul>
                    {g.decks.map((d) => (
                      <li key={d.id} className="border-t border-line first:border-t-0">
                        <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sunken">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--lc-pine)]"
                            checked={selected.has(d.id)}
                            onChange={(e) => toggle(d.id, e.target.checked)}
                          />
                          <span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span>
                          <span className="flex shrink-0 gap-3 text-sm tabular-nums">
                            <span className={d.counts.due ? 'font-bold text-pine' : 'text-muted'}>{t('deck.due', { count: d.counts.due })}</span>
                            <span className={d.counts.fresh ? 'font-bold text-sky' : 'text-muted'}>{t('deck.new', { count: d.counts.fresh })}</span>
                            <span className="hidden text-muted sm:inline">{t('deck.cardCount', { count: d.counts.total })}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        <section className="space-y-5">
          <div>
            <span className="label">{t('setup.mode')}</span>
            <Segmented
              name="mode"
              stacked
              value={mode}
              onChange={setMode}
              options={[
                { value: 'review', label: t('setup.review'), hint: t('setup.reviewHint') },
                { value: 'practice', label: t('setup.practice'), hint: t('setup.practiceHint') },
              ]}
            />
          </div>
          <div>
            <span className="label">{t('setup.direction')}</span>
            <Segmented
              name="direction"
              stacked
              single
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'forward', label: t('direction.forward'), hint: t('direction.forwardHint') },
                { value: 'reverse', label: t('direction.reverse'), hint: t('direction.reverseHint') },
                { value: 'both', label: t('direction.both'), hint: t('direction.bothHint') },
              ]}
            />
          </div>
          {mode === 'practice' && (
            <div>
              <span className="label">{t('setup.cards')}</span>
              <Segmented
                name="subset"
                stacked
                single
                value={subset}
                onChange={setSubset}
                options={[
                  { value: 'all', label: t('setup.allCards'), hint: t('deck.cardCount', { count: total }) },
                  { value: 'problem', label: t('setup.problemCards'), hint: t('setup.problemCardsHint', { count: subsets?.problem ?? 0 }) },
                  { value: 'missed', label: t('setup.missedCards'), hint: t('setup.missedCardsHint', { count: subsets?.missed ?? 0 }) },
                ]}
              />
            </div>
          )}
          <div className="panel space-y-1 p-4">
            <Toggle checked={shuffle} onChange={setShuffle} label={t('setup.shuffle')} hint={t('setup.shuffleHint')} />
            <div className="flex items-center justify-between gap-3 pt-2">
              <label htmlFor="limit" className="font-semibold">
                {t('setup.limit')}
              </label>
              <select id="limit" className="field w-auto" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {LIMITS.map((l) => (
                  <option key={l} value={l}>
                    {l === 0 ? t('setup.noLimit') : t('setup.limitCards', { count: l })}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="panel p-4">
            <p className="text-muted">{t('setup.estimate', { count: estimate })}</p>
            {mode === 'review' && remaining && remaining.newRemaining === 0 && fresh > 0 && (
              <p className="mt-1 text-sm text-muted">{t('setup.newLimitReached')}</p>
            )}
            <button className="btn-primary mt-3 w-full py-3 text-base" disabled={ids.length === 0} onClick={start}>
              <Play {...ICON} />
              {t('setup.start')}
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
