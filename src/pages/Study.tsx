import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check, Flame, PartyPopper, X } from 'lucide-react';
import { srsKey, type Card, type Direction } from '../db/schema';
import { updateSettings, useLoadedSettings, type Settings, type StudyConfig } from '../db/settings';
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
import { GoalRing, ICON, ProgressBar } from '../components/ui';

interface Tally {
  answers: number;
  correct: number;
  cards: Set<string>;
  missed: Set<string>;
  startedAt: number;
}

const newTally = (): Tally => ({ answers: 0, correct: 0, cards: new Set(), missed: new Set(), startedAt: Date.now() });

/** Which side shows what, depending on direction and what the card has. */
function sides(card: Card, dir: Direction) {
  const hasMedia = !!(card.mediaId && card.mediaKind);
  const reverse = dir === 'reverse' && (hasMedia || !!card.back);
  return { reverse, hasMedia };
}

function Title({ text, large }: { text: string; large?: boolean }) {
  return (
    <p className={`font-display font-semibold break-words text-center ${large ? 'text-4xl sm:text-5xl' : 'text-3xl'}`}>{text}</p>
  );
}

function CardFace({
  card,
  dir,
  revealed,
  settings,
}: {
  card: Card;
  dir: Direction;
  revealed: boolean;
  settings: Settings;
}) {
  const { reverse, hasMedia } = sides(card, dir);
  const media = hasMedia ? (
    <CardMedia
      key={card.mediaId}
      mediaId={card.mediaId!}
      kind={card.mediaKind!}
      prefs={settings}
      onRateChange={(playbackRate) => void updateSettings({ playbackRate })}
      onMutedChange={(muted) => void updateSettings({ muted })}
    />
  ) : null;
  const back = card.back ? <p className="text-center text-lg whitespace-pre-wrap">{card.back}</p> : null;

  if (!reverse) {
    return (
      <div className="flex w-full flex-col items-center gap-6">
        <Title text={card.front} large={!revealed} />
        {revealed && (
          <>
            {media}
            {back}
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex w-full flex-col items-center gap-6">
      {media ?? back}
      {revealed && (
        <>
          <Title text={card.front} />
          {media && back}
        </>
      )}
    </div>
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
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState<Tally>(newTally);
  const [finished, setFinished] = useState(false);
  const shownAt = useRef(Date.now());
  const goalDoneAtStart = useRef<boolean | null>(null);
  const streakAtStart = useRef<number | null>(null);

  const start = useCallback(
    async (cfg: StudyConfig, s: Settings) => {
      const session = await loadSession(cfg, s);
      setConfig(cfg);
      setData(session);
      setQueue(session.queue);
      setRevealed(false);
      setTally(newTally());
      setFinished(false);
      shownAt.current = Date.now();
    },
    [],
  );

  // Start once settings are loaded.
  useEffect(() => {
    if (!settings || data) return;
    if (!settings.lastStudy || settings.lastStudy.deckIds.length === 0) {
      navigate('/study/setup', { replace: true });
      return;
    }
    void start(settings.lastStudy, settings);
  }, [settings, data, navigate, start]);

  useEffect(() => {
    if (progress && goalDoneAtStart.current === null) {
      goalDoneAtStart.current = progress.todayDone;
      streakAtStart.current = progress.current;
    }
  }, [progress]);

  const current = queue[0];
  const card = current && data ? data.cards.get(current.cardId) : undefined;

  const reveal = useCallback(() => setRevealed(true), []);

  const advance = useCallback(
    (nextQueue: QueueItem[], ok: boolean, item: QueueItem) => {
      setTally((tl) => ({
        ...tl,
        answers: tl.answers + 1,
        correct: tl.correct + (ok ? 1 : 0),
        cards: new Set(tl.cards).add(item.cardId),
        missed: ok ? tl.missed : new Set(tl.missed).add(item.cardId),
      }));
      setQueue(nextQueue);
      setRevealed(false);
      shownAt.current = Date.now();
      if (nextQueue.length === 0) setFinished(true);
    },
    [],
  );

  const rate = useCallback(
    async (grade: Grade) => {
      if (!current || !data || busy) return;
      setBusy(true);
      try {
        const now = Date.now();
        const { next } = await recordReview(current, grade, now, now - shownAt.current);
        data.srs.set(next.key, next);
        const rest = queue.slice(1);
        const comesBack = next.due - now < LEARN_AHEAD_MS;
        const nextQueue = comesBack ? reinsert(rest, { ...current, isNew: false }, grade === Rating.Again ? 3 : 6) : rest;
        advance(nextQueue, grade !== Rating.Again, current);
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
        await recordPractice(current, knew, now, now - shownAt.current);
        const rest = queue.slice(1);
        // Missed cards come back at the end of the round until you know them.
        advance(knew ? rest : [...rest, current], knew, current);
      } finally {
        setBusy(false);
      }
    },
    [current, busy, queue, advance],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Escape') return navigate('/');
      if (finished || !current || !config) return;
      if (!revealed) {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          reveal();
        }
        return;
      }
      if (config.mode === 'review') {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) void rate(GRADES[n - 1]);
        else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          void rate(Rating.Good);
        }
      } else {
        if (e.key === '1' || e.key === 'ArrowLeft') void practice(false);
        if (e.key === '2' || e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          void practice(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finished, current, config, revealed, reveal, rate, practice, navigate]);

  if (!settings || !config || !data) {
    return <div className="min-h-dvh bg-paper" />;
  }

  const done = tally.answers;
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

  // --- Nothing to study --------------------------------------------------------
  if (data.queue.length === 0) {
    return (
      <div className="flex min-h-dvh flex-col bg-paper">
        {header}
        <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 text-center">
          <PartyPopper size={48} strokeWidth={2.2} className="text-ochre" />
          <h1 className="mt-4 font-display text-3xl font-semibold">{t('study.caughtUp')}</h1>
          <p className="mt-2 text-muted">
            {data.nextDue
              ? t('study.nextDue', { when: new Date(data.nextDue).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })
              : t('study.nothingDue')}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {config.mode === 'review' && (
              <button
                className="btn-primary"
                onClick={() => {
                  const cfg: StudyConfig = { ...config, mode: 'practice', missedOnly: false };
                  void updateSettings({ lastStudy: cfg });
                  void start(cfg, settings);
                }}
              >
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
    const accuracy = tally.answers ? Math.round((tally.correct / tally.answers) * 100) : 0;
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
              <div className="text-2xl font-bold tabular-nums">{accuracy}%</div>
              <div className="text-sm text-muted">{t('summary.accuracy')}</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums">{formatDuration(Date.now() - tally.startedAt)}</div>
              <div className="text-sm text-muted">{t('summary.time')}</div>
            </div>
          </div>

          {progress && (
            <div className="mt-4 flex items-center gap-4 text-left">
              <GoalRing value={progress.todayCount} goal={progress.goal} size={56} />
              <p className="text-muted">
                {progress.todayDone ? t('home.goalDone') : t('summary.toGoal', { count: progress.goal - progress.todayCount })}
              </p>
            </div>
          )}

          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {config.mode === 'practice' && tally.missed.size > 0 && (
              <button
                className="btn-primary"
                onClick={() => {
                  const cfg: StudyConfig = { ...config, missedOnly: true };
                  void updateSettings({ lastStudy: cfg });
                  void start(cfg, settings);
                }}
              >
                {t('summary.practiceMissed', { count: tally.missed.size })}
              </button>
            )}
            <button className={config.mode === 'practice' && tally.missed.size > 0 ? 'btn-secondary' : 'btn-primary'} onClick={() => void start(config, settings)}>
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
  const preview = revealed && config.mode === 'review' ? previewDue(data.srs.get(srsKey(current.cardId, current.dir)), Date.now()) : null;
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
        <div className="flex items-center justify-center gap-2 pt-2 text-sm text-muted">
          {current.isNew && <span className="chip bg-sky/15 text-sky">{t('stage.new')}</span>}
          <span>{current.dir === 'forward' ? t('direction.forwardShort') : t('direction.reverseShort')}</span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center py-6" aria-live="polite">
          <CardFace card={card} dir={current.dir} revealed={revealed} settings={settings} />
          {revealed && card.notes && (
            <p className="mt-6 max-w-xl rounded-md bg-sunken px-4 py-2 text-center text-sm whitespace-pre-wrap text-muted">{card.notes}</p>
          )}
        </div>
      </main>

      <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-3xl">
          {!revealed ? (
            <button className="btn-primary w-full py-3 text-base" onClick={reveal}>
              {t('study.show')}
              <kbd className="ml-2 hidden rounded-sm border border-on-pine/40 px-1.5 text-xs font-normal sm:inline">{t('study.spaceKey')}</kbd>
            </button>
          ) : config.mode === 'review' ? (
            <div className="grid grid-cols-4 gap-2">
              {GRADES.map((g, i) => {
                const parts = preview ? intervalParts(preview[g] - Date.now()) : null;
                return (
                  <button key={g} className={`btn flex-col gap-0 px-1 py-2 ${gradeStyle[g]}`} disabled={busy} onClick={() => void rate(g)}>
                    <span>{gradeLabel[g]}</span>
                    <span className="text-xs font-normal opacity-80 tabular-nums">
                      {parts ? t(`units.${parts.unit}`, { count: parts.value }) : ''}
                      <span className="hidden sm:inline"> · {i + 1}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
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
      </footer>
    </div>
  );
}
