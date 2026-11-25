import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check, Flame, PartyPopper, RotateCw, SkipForward, X } from 'lucide-react';
import { srsKey, uid, type Card, type Direction } from '../db/schema';
import { normalizeStudyConfig, updateSettings, useLoadedSettings, type Settings, type StudyConfig } from '../db/settings';
import { useProgress } from '../hooks/data';
import {
  GRADES,
  LEARN_AHEAD_MS,
  Rating,
  intervalParts,
  previewDue,
  recordPractice,
  recordReview,
  type Grade,
} from '../study/fsrs';
import { reinsert, type QueueItem } from '../study/queue';
import { loadSession, type SessionData } from '../study/session';
import { CardMedia } from '../components/CardMedia';
import { FlipCard } from '../components/FlipCard';
import { GoalRing, ICON, ProgressBar } from '../components/ui';

interface Tally {
  answers: number;
  correct: number;
  skipped: number;
  cards: Set<string>;
  missed: Set<string>;
  startedAt: number;
}

const newTally = (): Tally => ({ answers: 0, correct: 0, skipped: 0, cards: new Set(), missed: new Set(), startedAt: Date.now() });

/** Reverse (sign → word) only makes sense when the card has something besides its name. */
function sides(card: Card, dir: Direction) {
  const hasMedia = !!(card.mediaId && card.mediaKind);
  return { reverse: dir === 'reverse' && (hasMedia || !!card.back), hasMedia };
}

function Word({ text, size = 'lg' }: { text: string; size?: 'lg' | 'md' }) {
  return (
    <p
      data-testid="card-word"
      className={`text-center font-display font-semibold break-words ${size === 'lg' ? 'text-4xl sm:text-5xl' : 'text-2xl sm:text-3xl'}`}
    >
      {text}
    </p>
  );
}

function Extras({ card, showBack }: { card: Card; showBack: boolean }) {
  if (!(showBack && card.back) && !card.notes) return null;
  return (
    <div className="w-full shrink-0 space-y-2 text-center">
      {showBack && card.back && <p className="text-lg whitespace-pre-wrap">{card.back}</p>}
      {card.notes && <p className="rounded-md bg-sunken px-3 py-1.5 text-sm whitespace-pre-wrap text-muted">{card.notes}</p>}
    </div>
  );
}

function StudyCard({
  card,
  dir,
  flipped,
  seenBack,
  settings,
  onFlip,
  cardRef,
}: {
  card: Card;
  dir: Direction;
  flipped: boolean;
  seenBack: boolean;
  settings: Settings;
  onFlip: () => void;
  cardRef: React.Ref<HTMLDivElement>;
}) {
  const { t } = useTranslation();
  const { reverse, hasMedia } = sides(card, dir);
  const media = (active: boolean) =>
    hasMedia ? (
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <CardMedia
          fill
          active={active}
          videoClickPauses={false}
          mediaId={card.mediaId!}
          kind={card.mediaKind!}
          prefs={settings}
          onRateChange={(playbackRate) => void updateSettings({ playbackRate })}
          onMutedChange={(muted) => void updateSettings({ muted })}
        />
      </div>
    ) : null;
  const hint = !seenBack && (
    <p className="flex shrink-0 items-center gap-1.5 text-sm text-muted">
      <RotateCw size={14} strokeWidth={2.4} />
      {t('study.flipHint')}
    </p>
  );
  const face = 'flex h-full flex-col items-center gap-4 overflow-y-auto p-5 sm:p-6';

  const front = reverse ? (
    <div className={`${face} justify-center`}>
      {media(!flipped) ?? <p className="my-auto text-center text-2xl whitespace-pre-wrap">{card.back}</p>}
      {hint}
    </div>
  ) : (
    <div className={`${face} justify-center`}>
      <div className="flex flex-1 items-center">
        <Word text={card.front} />
      </div>
      {hint}
    </div>
  );

  const back = reverse ? (
    <div className={`${face} justify-center`}>
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <Word text={card.front} />
        <Extras card={card} showBack={hasMedia} />
      </div>
    </div>
  ) : (
    <div className={`${face} ${hasMedia ? '' : 'justify-center'}`}>
      {seenBack && (
        <>
          <Word text={card.front} size={hasMedia ? 'md' : 'lg'} />
          {media(flipped)}
          <Extras card={card} showBack />
        </>
      )}
    </div>
  );

  return (
    <FlipCard
      ref={cardRef}
      deal
      flipped={flipped}
      onFlip={onFlip}
      label={t('study.flipLabel')}
      className="mx-auto h-[min(64dvh,34rem)] w-full max-w-2xl"
      front={front}
      back={back}
    />
  );
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function StudyPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settings = useLoadedSettings();
  const progress = useProgress();
  const [config, setConfig] = useState<StudyConfig | null>(null);
  const [data, setData] = useState<SessionData | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [seenBack, setSeenBack] = useState(false);
  const [deal, setDeal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState<Tally>(newTally);
  const [finished, setFinished] = useState(false);
  const shownAt = useRef(Date.now());
  const sessionId = useRef(uid());
  const cardRef = useRef<HTMLDivElement>(null);
  const goalDoneAtStart = useRef<boolean | null>(null);

  const start = useCallback(async (cfg: StudyConfig, s: Settings) => {
    const session = await loadSession(cfg, s);
    sessionId.current = uid();
    setConfig(cfg);
    setData(session);
    setQueue(session.queue);
    setFlipped(false);
    setSeenBack(false);
    setDeal((d) => d + 1);
    setTally(newTally());
    setFinished(false);
    shownAt.current = Date.now();
  }, []);

  // Start once settings are loaded.
  useEffect(() => {
    if (!settings || data) return;
    if (!settings.lastStudy || settings.lastStudy.deckIds.length === 0) {
      navigate('/study/setup', { replace: true });
      return;
    }
    void start(normalizeStudyConfig(settings.lastStudy), settings);
  }, [settings, data, navigate, start]);

  useEffect(() => {
    if (progress && goalDoneAtStart.current === null) goalDoneAtStart.current = progress.todayDone;
  }, [progress]);

  // Keep keyboard focus on the current card, so Space flips it and buttons aren't re-pressed.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [deal]);

  const current = queue[0];
  const card = current && data ? data.cards.get(current.cardId) : undefined;

  const flip = useCallback(() => {
    if (busy) return; // an answer is being saved; the next card is about to appear
    setFlipped((f) => !f);
    setSeenBack(true);
  }, [busy]);

  const advance = useCallback((nextQueue: QueueItem[], outcome: 'correct' | 'missed' | 'skipped', item: QueueItem) => {
    setTally((tl) =>
      outcome === 'skipped'
        ? { ...tl, skipped: tl.skipped + 1 }
        : {
            ...tl,
            answers: tl.answers + 1,
            correct: tl.correct + (outcome === 'correct' ? 1 : 0),
            cards: new Set(tl.cards).add(item.cardId),
            missed: outcome === 'missed' ? new Set(tl.missed).add(item.cardId) : tl.missed,
          },
    );
    setQueue(nextQueue);
    setFlipped(false);
    setSeenBack(false);
    setDeal((d) => d + 1);
    shownAt.current = Date.now();
    if (nextQueue.length === 0) setFinished(true);
  }, []);

  const rate = useCallback(
    async (grade: Grade) => {
      if (!current || !data || busy) return;
      setBusy(true);
      try {
        const now = Date.now();
        const { next } = await recordReview(current, grade, now, now - shownAt.current, sessionId.current);
        data.srs.set(next.key, next);
        const rest = queue.slice(1);
        const comesBack = next.due - now < LEARN_AHEAD_MS;
        const nextQueue = comesBack ? reinsert(rest, { ...current, isNew: false }, grade === Rating.Again ? 3 : 6) : rest;
        advance(nextQueue, grade === Rating.Again ? 'missed' : 'correct', current);
      } finally {
        setBusy(false);
      }
    },
    [current, data, busy, queue, advance],
  );

  const practice = useCallback(
    async (knew: boolean) => {
      if (!current || busy) return;
      setBusy(true);
      try {
        const now = Date.now();
        await recordPractice(current, knew, now, now - shownAt.current, sessionId.current);
        const rest = queue.slice(1);
        // Missed cards come back at the end of the round until you know them.
        advance(knew ? rest : [...rest, current], knew ? 'correct' : 'missed', current);
      } finally {
        setBusy(false);
      }
    },
    [current, busy, queue, advance],
  );

  /** Next card without grading: nothing is recorded, and a review card stays due. */
  const skip = useCallback(() => {
    if (!current || busy) return;
    advance(queue.slice(1), 'skipped', current);
  }, [current, busy, queue, advance]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (target.closest('input, textarea, select')) return;
      if (e.key === 'Escape') return navigate('/');
      if (finished || !current || !config) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (target.closest('button')) return; // let focused buttons act normally
        e.preventDefault();
        flip();
        return;
      }
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 's') {
        skip();
        return;
      }
      if (!seenBack) return;
      if (config.mode === 'review') {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) void rate(GRADES[n - 1]);
      } else {
        if (e.key === '1' || e.key === 'ArrowLeft') void practice(false);
        if (e.key === '2') void practice(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finished, current, config, seenBack, flip, skip, rate, practice, navigate]);

  if (!settings || !config || !data) {
    return <div className="min-h-dvh bg-paper" />;
  }

  const done = tally.answers + tally.skipped;
  const total = done + queue.length;

  const header = (
    <header className="flex items-center gap-3 px-4 py-3">
      <Link to="/" className="btn-ghost btn-sm px-2" aria-label={t('study.exit')} title={t('study.exit')}>
        <X {...ICON} />
      </Link>
      <div className="flex-1">
        <ProgressBar value={finished ? total : done} max={Math.max(1, total)} label={t('study.progress')} />
      </div>
      <span className="text-sm font-semibold text-muted tabular-nums">
        {finished ? total : Math.min(done + 1, total)} / {total}
      </span>
      <span className="chip bg-sunken text-muted">{config.mode === 'review' ? t('setup.review') : t('setup.practice')}</span>
    </header>
  );

  const restart = (cfg: StudyConfig) => {
    void updateSettings({ lastStudy: cfg });
    void start(cfg, settings);
  };

  // --- Nothing to study --------------------------------------------------------
  if (data.queue.length === 0) {
    return (
      <div className="flex min-h-dvh flex-col bg-paper">
        {header}
        <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 text-center">
          <PartyPopper size={48} strokeWidth={2.2} className="text-ochre" />
          <h1 className="mt-4 font-display text-3xl font-semibold">{t('study.caughtUp')}</h1>
          <p className="mt-2 text-muted">
            {config.mode === 'practice' && config.subset !== 'all'
              ? t(config.subset === 'problem' ? 'study.noProblems' : 'study.noMissed')
              : data.nextDue
                ? t('study.nextDue', { when: new Date(data.nextDue).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })
                : t('study.nothingDue')}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {(config.mode === 'review' || config.subset !== 'all') && (
              <button className="btn-primary" onClick={() => restart({ ...config, mode: 'practice', subset: 'all' })}>
                {t('study.practiceAnyway')}
              </button>
            )}
            <Link to="/study/setup" className="btn-secondary">
              {t('study.changeSetup')}
            </Link>
            <Link to="/" className="btn-secondary">
              {t('deck.backToLibrary')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // --- Summary -------------------------------------------------------------------
  if (finished) {
    const accuracy = tally.answers ? `${Math.round((tally.correct / tally.answers) * 100)}%` : '–';
    const goalJustReached = progress?.todayDone && goalDoneAtStart.current === false;
    return (
      <div className="flex min-h-dvh flex-col bg-paper">
        {header}
        <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-8 text-center">
          {goalJustReached ? (
            <>
              <Flame size={56} strokeWidth={2.2} fill="currentColor" className="animate-[pop_600ms_ease-out] text-clay" />
              <h1 className="mt-3 font-display text-3xl font-semibold">{t('summary.goalReached')}</h1>
              <p className="mt-1 text-lg font-semibold text-clay">{t('streak.days', { count: progress?.current ?? 0 })}</p>
            </>
          ) : (
            <h1 className="font-display text-3xl font-semibold">{t('summary.title')}</h1>
          )}

          <div className="panel mt-6 grid w-full grid-cols-3 divide-x divide-line py-4">
            <div>
              <div className="text-2xl font-bold tabular-nums">{tally.cards.size}</div>
              <div className="text-sm text-muted">{t('summary.cards')}</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums">{accuracy}</div>
              <div className="text-sm text-muted">{t('summary.accuracy')}</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums">{formatDuration(Date.now() - tally.startedAt)}</div>
              <div className="text-sm text-muted">{t('summary.time')}</div>
            </div>
          </div>
          {tally.skipped > 0 && <p className="mt-3 text-sm text-muted">{t('summary.skipped', { count: tally.skipped })}</p>}

          {progress && (
            <div className="mt-4 flex items-center gap-4 text-left">
              <GoalRing value={progress.todayCount} goal={progress.goal} size={56} />
              <p className="text-muted">
                {progress.todayDone ? t('home.goalDone') : t('summary.toGoal', { count: progress.goal - progress.todayCount })}
              </p>
            </div>
          )}

          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {tally.missed.size > 0 && (
              <button className="btn-primary" onClick={() => restart({ ...config, mode: 'practice', subset: 'missed' })}>
                {t('summary.practiceMissed', { count: tally.missed.size })}
              </button>
            )}
            <button className={tally.missed.size > 0 ? 'btn-secondary' : 'btn-primary'} onClick={() => void start(config, settings)}>
              {t('summary.again')}
            </button>
            <Link to="/" className="btn-secondary">
              {t('deck.backToLibrary')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // --- Card -------------------------------------------------------------------------
  if (!card || !current) return null;
  const preview = seenBack && config.mode === 'review' ? previewDue(data.srs.get(srsKey(current.cardId, current.dir)), Date.now()) : null;
  const gradeStyle: Record<Grade, string> = {
    [Rating.Again]: 'border-clay text-clay hover:bg-clay-soft',
    [Rating.Hard]: 'border-ochre text-ochre hover:bg-ochre-soft',
    [Rating.Good]: 'border-pine bg-pine text-on-pine hover:bg-pine-strong',
    [Rating.Easy]: 'border-sky text-sky hover:bg-sky/10',
  } as Record<Grade, string>;
  const gradeLabel: Record<Grade, string> = {
    [Rating.Again]: t('grade.again'),
    [Rating.Hard]: t('grade.hard'),
    [Rating.Good]: t('grade.good'),
    [Rating.Easy]: t('grade.easy'),
  } as Record<Grade, string>;

  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      {header}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4">
        <div className="flex items-center justify-center gap-2 pt-1 pb-3 text-sm text-muted">
          {current.isNew && <span className="chip bg-sky/15 text-sky">{t('stage.new')}</span>}
          <span>{current.dir === 'forward' ? t('direction.forwardShort') : t('direction.reverseShort')}</span>
        </div>
        <div className="flex flex-1 items-center justify-center pb-6" aria-live="polite">
          <StudyCard
            key={deal}
            card={card}
            dir={current.dir}
            flipped={flipped}
            seenBack={seenBack}
            settings={settings}
            onFlip={flip}
            cardRef={cardRef}
          />
        </div>
      </main>

      <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-3xl items-stretch gap-2">
          <button
            className="btn-secondary shrink-0 px-3"
            disabled={busy}
            onClick={skip}
            aria-label={t('study.skip')}
            title={t('study.skipHint')}
          >
            <SkipForward {...ICON} />
            <span className="hidden sm:inline">{t('study.skip')}</span>
          </button>
          {!seenBack ? (
            <button className="btn-primary flex-1 py-3 text-base" onClick={flip}>
              {t('study.show')}
            </button>
          ) : config.mode === 'review' ? (
            <div className="grid flex-1 grid-cols-4 gap-2">
              {GRADES.map((g) => {
                const parts = preview ? intervalParts(preview[g] - Date.now()) : null;
                return (
                  <button key={g} className={`btn flex-col gap-0 px-1 py-2 ${gradeStyle[g]}`} disabled={busy} onClick={() => void rate(g)}>
                    <span>{gradeLabel[g]}</span>
                    <span className="text-xs font-normal opacity-80 tabular-nums">
                      {parts ? t(`units.${parts.unit}`, { count: parts.value }) : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-2 gap-2">
              <button className="btn border-clay py-3 text-clay hover:bg-clay-soft" disabled={busy} onClick={() => void practice(false)}>
                <X {...ICON} />
                {t('study.missed')}
              </button>
              <button className="btn-primary py-3" disabled={busy} onClick={() => void practice(true)}>
                <Check {...ICON} />
                {t('study.knew')}
              </button>
            </div>
          )}
        </div>
        <p className="mx-auto mt-2 hidden max-w-3xl text-center text-xs text-muted sm:block">
          {config.mode === 'review' ? t('study.keysReview') : t('study.keysPractice')}
        </p>
      </footer>
    </div>
  );
}
