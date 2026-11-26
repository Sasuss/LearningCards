import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check, Flame, PartyPopper, RotateCw, SkipForward, Undo2, X } from 'lucide-react';
import { uid, type Card, type Direction, type SrsRecord } from '../db/schema';
import { normalizeStudyConfig, updateSettings, useLoadedSettings, type Settings, type StudyConfig } from '../db/settings';
import { useProgress } from '../hooks/data';
import { LEARN_AHEAD_MS, Rating, recordPractice, recordReview, undoAnswer } from '../study/fsrs';
import { SWIPE_THRESHOLD, useSwipe } from '../hooks/swipe';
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

type Outcome = 'correct' | 'missed' | 'skipped';

/** What is needed to take the last answer (or skip) back. */
interface UndoStep {
  queue: QueueItem[];
  tally: Tally;
  reviewId?: number;
  schedule?: { key: string; prev?: SrsRecord };
}

/** How long an answered card takes to fly off before the next one is dealt. */
const EXIT_MS = 220;
const pause = () =>
  new Promise<void>((resolve) =>
    setTimeout(resolve, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : EXIT_MS),
  );

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
  leaving,
}: {
  /** The card is flying off: its video stops. */
  leaving: boolean;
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
          active={active && !leaving}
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
      className="h-[min(64dvh,34rem)] w-full"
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
  const [leaving, setLeaving] = useState<Outcome | null>(null);
  const [lastStep, setLastStep] = useState<UndoStep | null>(null);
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
    setLastStep(null);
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

  const swipe = useSwipe((right) => void answer(right), !busy && !finished);

  const advance = useCallback(
    (nextQueue: QueueItem[], outcome: Outcome, item: QueueItem, undo: Pick<UndoStep, 'reviewId' | 'schedule'>) => {
      setLastStep({ queue, tally, ...undo });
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
    },
    [queue, tally],
  );

  /** Right or Wrong. In Review mode they are FSRS "Good" and "Again". The card flies off while it's saved. */
  const answer = useCallback(
    async (right: boolean) => {
      if (!current || !data || !config || busy) return;
      setBusy(true);
      setLeaving(right ? 'correct' : 'missed');
      try {
        const now = Date.now();
        const ms = now - shownAt.current;
        const rest = queue.slice(1);
        if (config.mode === 'review') {
          const [{ next, prev, reviewId }] = await Promise.all([
            recordReview(current, right ? Rating.Good : Rating.Again, now, ms, sessionId.current),
            pause(),
          ]);
          data.srs.set(next.key, next);
          // A card still in its first learning steps (new or just missed) comes back later in this session.
          const comesBack = next.due - now < LEARN_AHEAD_MS;
          const nextQueue = comesBack ? reinsert(rest, { ...current, isNew: false }, right ? 6 : 3) : rest;
          advance(nextQueue, right ? 'correct' : 'missed', current, { reviewId, schedule: { key: next.key, prev } });
        } else {
          const [reviewId] = await Promise.all([recordPractice(current, right, now, ms, sessionId.current), pause()]);
          // Missed cards come back at the end of the round until you know them.
          advance(right ? rest : [...rest, current], right ? 'correct' : 'missed', current, { reviewId });
        }
      } finally {
        setBusy(false);
        setLeaving(null);
        swipe.reset();
      }
    },
    [current, data, config, busy, queue, advance, swipe],
  );

  /** Next card without grading: nothing is recorded, and a review card stays due. */
  const skip = useCallback(async () => {
    if (!current || busy) return;
    setBusy(true);
    setLeaving('skipped');
    try {
      await pause();
      advance(queue.slice(1), 'skipped', current, {});
    } finally {
      setBusy(false);
      setLeaving(null);
      swipe.reset();
    }
  }, [current, busy, queue, advance, swipe]);

  /** Takes back the last answer or skip and shows that card again. */
  const undo = useCallback(async () => {
    if (!lastStep || !data || busy) return;
    setBusy(true);
    try {
      const { reviewId, schedule } = lastStep;
      if (reviewId !== undefined) await undoAnswer(reviewId, schedule);
      if (schedule) {
        if (schedule.prev) data.srs.set(schedule.key, schedule.prev);
        else data.srs.delete(schedule.key);
      }
      setQueue(lastStep.queue);
      setTally(lastStep.tally);
      setLastStep(null);
      setFlipped(false);
      setSeenBack(false);
      setDeal((d) => d + 1);
      setFinished(false);
      shownAt.current = Date.now();
    } finally {
      setBusy(false);
    }
  }, [lastStep, data, busy]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (target.closest('input, textarea, select')) return;
      if (e.key === 'Escape') return navigate('/');
      if (e.key.toLowerCase() === 'z') return void undo();
      if (finished || !current || !config) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (target.closest('button')) return; // let focused buttons act normally
        e.preventDefault();
        flip();
        return;
      }
      // Same order as the buttons: ← wrong, S skip, → right (1 and 2 work too).
      if (e.key === 'ArrowLeft' || e.key === '1') void answer(false);
      else if (e.key === 'ArrowRight' || e.key === '2') void answer(true);
      else if (e.key.toLowerCase() === 's') void skip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finished, current, config, flip, skip, answer, undo, navigate]);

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
      <button
        type="button"
        className="btn-ghost btn-sm px-2"
        disabled={!lastStep || busy}
        onClick={() => void undo()}
        aria-label={t('study.undo')}
        title={t('study.undoHint')}
      >
        <Undo2 {...ICON} />
      </button>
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

          <div className="panel rise-in mt-6 grid w-full grid-cols-3 divide-x divide-line py-4" style={{ '--i': 1 } as CSSProperties}>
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
            <div className="rise-in mt-4 flex items-center gap-4 text-left" style={{ '--i': 3 } as CSSProperties}>
              <GoalRing value={progress.todayCount} goal={progress.goal} size={56} />
              <p className="text-muted">
                {progress.todayDone ? t('home.goalDone') : t('summary.toGoal', { count: progress.goal - progress.todayCount })}
              </p>
            </div>
          )}

          <div className="rise-in mt-8 flex flex-wrap justify-center gap-2" style={{ '--i': 5 } as CSSProperties}>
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

  // Where the card is: following a swipe, or flying off after an answer.
  const lean = leaving === 'correct' ? 1 : leaving === 'missed' ? -1 : leaving ? 0 : clamp(swipe.dx / SWIPE_THRESHOLD, -1, 1);
  const transform =
    leaving === 'correct'
      ? 'translateX(130%) rotate(12deg)'
      : leaving === 'missed'
        ? 'translateX(-130%) rotate(-12deg)'
        : leaving === 'skipped'
          ? 'translateY(-28px) scale(0.96)'
          : swipe.dx
            ? `translateX(${swipe.dx}px) rotate(${swipe.dx / 22}deg)`
            : undefined;

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-paper">
      {header}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4">
        <div className="flex items-center justify-center gap-2 pt-1 pb-3 text-sm text-muted">
          {current.isNew && <span className="chip bg-sky/15 text-sky">{t('stage.new')}</span>}
          <span>{current.dir === 'forward' ? t('direction.forwardShort') : t('direction.reverseShort')}</span>
        </div>
        <div className="flex flex-1 items-center justify-center pb-6" aria-live="polite">
          <div
            key={deal}
            data-testid="swipe-card"
            className={`swipe-card relative w-full max-w-2xl select-none ${swipe.dragging ? 'is-dragging' : ''} ${leaving ? 'is-leaving' : ''}`}
            style={{ transform, opacity: leaving ? 0 : 1 }}
            {...swipe.handlers}
          >
            <StudyCard
              card={card}
              dir={current.dir}
              flipped={flipped}
              seenBack={seenBack}
              settings={settings}
              onFlip={flip}
              cardRef={cardRef}
              leaving={!!leaving}
            />
            <div
              aria-hidden="true"
              className="swipe-stamp pointer-events-none absolute inset-0 z-10 rounded-card border-4 border-pine"
              style={{ opacity: Math.max(0, lean) }}
            >
              <span className="chip absolute top-4 left-4 bg-pine px-3 py-1 text-base text-on-pine">
                <Check {...ICON} />
                {t('study.right')}
              </span>
            </div>
            <div
              aria-hidden="true"
              className="swipe-stamp pointer-events-none absolute inset-0 z-10 rounded-card border-4 border-clay"
              style={{ opacity: Math.max(0, -lean) }}
            >
              <span className="chip absolute top-4 right-4 bg-clay px-3 py-1 text-base text-on-pine">
                <X {...ICON} />
                {t('study.wrong')}
              </span>
            </div>
          </div>
        </div>
      </main>

      <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-3xl grid-cols-[1fr_auto_1fr] gap-2">
          <button className="btn border-clay px-2 py-3 text-base text-clay hover:bg-clay-soft" disabled={busy} onClick={() => void answer(false)}>
            <X {...ICON} />
            {t('study.wrong')}
          </button>
          <button className="btn-secondary px-3 py-3 text-base" disabled={busy} onClick={() => void skip()} title={t('study.skipHint')}>
            <SkipForward {...ICON} />
            {t('study.skip')}
          </button>
          <button className="btn-primary px-2 py-3 text-base" disabled={busy} onClick={() => void answer(true)}>
            <Check {...ICON} />
            {t('study.right')}
          </button>
        </div>
        <p className="mx-auto mt-2 hidden max-w-3xl text-center text-xs text-muted sm:block">{t('study.keys')}</p>
        <p className="mx-auto mt-2 max-w-3xl text-center text-xs text-muted sm:hidden">{t('study.swipeHint')}</p>
      </footer>
    </div>
  );
}
