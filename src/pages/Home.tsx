import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronRight, FolderPlus, GraduationCap, Layers, Play, Upload } from 'lucide-react';
import { useCardPerformance, useLibrary, useProgress, type DeckWithCounts } from '../hooks/data';
import { preparePractice } from '../study/start';
import { useSettings } from '../db/settings';
import { createDeck } from '../db/repo';
import { DeckDialog } from '../components/DeckDialog';
import { EmptyState, GoalRing, ICON, PageHeader, StreakBadge } from '../components/ui';

export const studyLink = (deckIds: string[]) => `/study/setup?decks=${encodeURIComponent(deckIds.join(','))}`;

function DeckRow({ deck, index }: { deck: DeckWithCounts; index: number }) {
  const { t } = useTranslation();
  const { total, due, fresh } = deck.counts;
  return (
    <li className="rise-in flex items-center gap-2 border-b border-line last:border-b-0" style={{ '--i': index } as CSSProperties}>
      <Link to={`/deck/${deck.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-sunken">
        <Layers size={20} strokeWidth={2.4} className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{deck.name}</div>
          <div className="text-sm text-muted">{t('deck.cardCount', { count: total })}</div>
        </div>
        <div className="flex shrink-0 gap-3 text-sm tabular-nums">
          <span className={due ? 'font-bold text-pine' : 'text-muted'} title={t('deck.dueHint')}>
            {t('deck.due', { count: due })}
          </span>
          <span className={fresh ? 'font-bold text-sky' : 'text-muted'} title={t('deck.newHint')}>
            {t('deck.new', { count: fresh })}
          </span>
        </div>
        <ChevronRight size={18} strokeWidth={2.4} className="shrink-0 text-muted" />
      </Link>
      <Link
        to={studyLink([deck.id])}
        className="btn-ghost btn-sm mr-2 px-2 text-pine"
        aria-label={t('home.studyDeck', { name: deck.name })}
        title={t('home.studyDeck', { name: deck.name })}
      >
        <Play {...ICON} />
      </Link>
    </li>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const library = useLibrary();
  const progress = useProgress();
  const settings = useSettings();
  const [creating, setCreating] = useState(false);
  const performance = useCardPerformance();

  if (!library) return null;
  const { decks, groups } = library;
  const totals = decks.reduce(
    (acc, d) => ({ cards: acc.cards + d.counts.total, due: acc.due + d.counts.due, fresh: acc.fresh + d.counts.fresh }),
    { cards: 0, due: 0, fresh: 0 },
  );
  const problemCount = performance ? [...performance.values()].filter((p) => p.problem).length : 0;
  const lastDecks = settings.lastStudy?.deckIds.filter((id) => decks.some((d) => d.id === id)) ?? [];

  const newDeck = (
    <DeckDialog
      open={creating}
      onClose={() => setCreating(false)}
      title={t('home.newDeck')}
      onSave={async (name, group) => {
        const deck = await createDeck(name, 'manual', group);
        navigate(`/deck/${deck.id}`);
      }}
    />
  );

  if (decks.length === 0) {
    return (
      <>
        <PageHeader title={t('home.title')} />
        <EmptyState icon={<GraduationCap size={44} strokeWidth={2.2} />} title={t('home.emptyTitle')}>
          <p>{t('home.emptyText')}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link to="/import" className="btn-primary">
              <Upload {...ICON} />
              {t('home.importVideos')}
            </Link>
            <button className="btn-secondary" onClick={() => setCreating(true)}>
              <FolderPlus {...ICON} />
              {t('home.newDeck')}
            </button>
          </div>
        </EmptyState>
        {newDeck}
      </>
    );
  }

  const streakText = !progress
    ? ''
    : progress.todayDone
      ? t('home.goalDone')
      : progress.atRisk
        ? t('home.keepStreak', { count: progress.goal - progress.todayCount })
        : t('home.startStreak', { count: progress.goal - progress.todayCount });

  return (
    <>
      <PageHeader
        title={t('home.title')}
        subtitle={`${t('common.decks', { count: decks.length })} · ${t('deck.cardCount', { count: totals.cards })}`}
      />

      <section className="panel mb-8 grid gap-6 p-5 sm:grid-cols-[1fr_auto] sm:items-center" aria-label={t('home.today')}>
        <div className="flex items-center gap-5">
          {progress && <GoalRing value={progress.todayCount} goal={progress.goal} size={72} />}
          <div>
            {progress && <StreakBadge days={progress.current} active={progress.todayDone} />}
            <p className="mt-1 text-muted">{streakText}</p>
            <p className="mt-1 text-sm">
              <span className="font-bold text-pine">{t('deck.due', { count: totals.due })}</span>
              {' · '}
              <span className="font-bold text-sky">{t('deck.new', { count: totals.fresh })}</span>
            </p>
            {problemCount > 0 && (
              <button
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-clay hover:underline"
                onClick={async () => {
                  await preparePractice(
                    decks.map((d) => d.id),
                    'problem',
                  );
                  navigate('/study');
                }}
              >
                <AlertTriangle size={15} strokeWidth={2.6} />
                {t('problems.homeLink', { count: problemCount })}
              </button>
            )}
          </div>
        </div>
        <Link to={studyLink(lastDecks)} className="btn-primary px-6 py-3 text-base">
          <Play {...ICON} />
          {t('home.study')}
        </Link>
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t('home.decks')}</h2>
        <div className="flex gap-2">
          <button className="btn-secondary btn-sm" onClick={() => setCreating(true)}>
            <FolderPlus {...ICON} />
            {t('home.newDeck')}
          </button>
          <Link to="/import" className="btn-secondary btn-sm">
            <Upload {...ICON} />
            {t('nav.import')}
          </Link>
        </div>
      </div>

      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.name ?? '__none__'}>
            {(g.name || groups.length > 1) && (
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <h3 className="text-sm font-bold tracking-wide text-muted uppercase">{g.name ?? t('home.otherDecks')}</h3>
                {g.decks.length > 1 && (
                  <Link to={studyLink(g.decks.map((d) => d.id))} className="text-sm font-semibold text-pine hover:underline">
                    {t('home.studyGroup')}
                  </Link>
                )}
              </div>
            )}
            <ul className="panel overflow-hidden">
              {g.decks.map((d, i) => (
                <DeckRow key={d.id} deck={d} index={i} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {newDeck}
    </>
  );
}
