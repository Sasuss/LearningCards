import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Play } from 'lucide-react';
import { db } from '../db/schema';
import { useSettings } from '../db/settings';
import { useCardPerformance, useLibrary, useProgress, type DeckWithCounts } from '../hooks/data';
import { problemList } from '../stats/problems';
import { preparePractice } from '../study/start';
import { addDays, dayKey, dayStart, parseDayKey, weekdayMon } from '../stats/dayKey';
import { stageOf, type CardStage } from '../study/fsrs';
import { EmptyState, ICON, PageHeader } from '../components/ui';

// --- Shared tooltip --------------------------------------------------------------

interface Tip {
  x: number;
  y: number;
  value: string;
  label: string;
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm whitespace-nowrap shadow-sm"
      style={{ left: tip.x, top: tip.y - 8 }}
    >
      <div className="font-bold text-ink tabular-nums">{tip.value}</div>
      <div className="text-muted">{tip.label}</div>
    </div>
  );
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const fmtDay = (key: string, lang: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parseDayKey(key).toLocaleDateString(lang, opts);

// --- Heatmap ------------------------------------------------------------------------

const CELL = 12;
const GAP = 3;

function level(count: number, goal: number): number {
  if (count === 0) return 0;
  if (count < goal / 2) return 1;
  if (count < goal) return 2;
  if (count < goal * 2) return 3;
  return 4;
}

function Heatmap({ counts, today, goal }: { counts: Map<string, number>; today: string; goal: number }) {
  const { t, i18n } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const weeks = 53;
  // Start on the Monday 52 weeks before this week's Monday.
  const start = addDays(today, -weekdayMon(today) - (weeks - 1) * 7);
  const days: { key: string; col: number; row: number }[] = [];
  for (let i = 0; ; i++) {
    const key = addDays(start, i);
    if (key > today) break;
    days.push({ key, col: Math.floor(i / 7), row: i % 7 });
  }
  const top = 18;
  const left = 26;
  const width = left + weeks * (CELL + GAP);
  const height = top + 7 * (CELL + GAP);

  const months = days.filter((d) => d.row === 0 && parseDayKey(d.key).getDate() <= 7);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, []);

  return (
    <div className="relative">
      <div ref={scroller} className="overflow-x-auto pb-2">
        <svg width={width} height={height} role="img" aria-label={t('stats.heatmapLabel')} className="block">
          {months.map((m) => (
            <text key={m.key} x={left + m.col * (CELL + GAP)} y={11} fontSize="11" fill="var(--lc-muted)">
              {fmtDay(m.key, i18n.language, { month: 'short' })}
            </text>
          ))}
          {[0, 2, 4].map((r) => (
            <text key={r} x={0} y={top + r * (CELL + GAP) + CELL - 2} fontSize="10" fill="var(--lc-muted)">
              {fmtDay(addDays(start, r), i18n.language, { weekday: 'short' })}
            </text>
          ))}
          {days.map((d) => {
            const c = counts.get(d.key) ?? 0;
            const x = left + d.col * (CELL + GAP);
            const y = top + d.row * (CELL + GAP);
            return (
              <rect
                key={d.key}
                x={x}
                y={y}
                width={CELL}
                height={CELL}
                rx={2}
                fill={`var(--lc-seq-${level(c, goal)})`}
                stroke={d.key === today ? 'var(--lc-ink)' : 'none'}
                strokeWidth={d.key === today ? 1.5 : 0}
                onPointerEnter={() => {
                  const sl = scroller.current?.scrollLeft ?? 0;
                  setTip({ x: x + CELL / 2 - sl, y, value: t('stats.cards', { count: c }), label: fmtDay(d.key, i18n.language) });
                }}
                onPointerLeave={() => setTip(null)}
              >
                <title>{`${fmtDay(d.key, i18n.language)}: ${t('stats.cards', { count: c })}`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <Tooltip tip={tip} />
      <div className="mt-1 flex items-center justify-end gap-1.5 text-xs text-muted">
        <span>{t('stats.less')}</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="inline-block h-3 w-3 rounded-[2px]" style={{ background: `var(--lc-seq-${l})` }} />
        ))}
        <span>{t('stats.more')}</span>
      </div>
    </div>
  );
}

// --- Reviews per day (columns) ------------------------------------------------------

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

function DailyColumns({ series, goal }: { series: { key: string; count: number }[]; goal: number }) {
  const { t, i18n } = useTranslation();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const height = 180;
  const pad = { top: 12, right: 8, bottom: 22, left: 30 };
  const max = niceMax(Math.max(goal, ...series.map((s) => s.count)));
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const slot = series.length ? plotW / series.length : 0;
  const barW = Math.min(24, Math.max(2, slot - 2));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={t('stats.dailyLabel')} className="block">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke="var(--lc-line)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize="11" fill="var(--lc-muted)" className="tabular-nums">
                {v}
              </text>
            </g>
          ))}
          {series.map((s, i) => {
            const cx = pad.left + slot * i + slot / 2;
            const h = Math.max(0, y(0) - y(s.count));
            const r = Math.min(4, h, barW / 2);
            const x0 = cx - barW / 2;
            const yTop = y(s.count);
            // Rounded data-end, square at the baseline.
            const path =
              h > 0
                ? `M${x0},${y(0)} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + barW - r} Q${x0 + barW},${yTop} ${x0 + barW},${yTop + r} V${y(0)} Z`
                : '';
            const show = () => {
              setHover(s.key);
              setTip({ x: cx, y: yTop, value: t('stats.cards', { count: s.count }), label: fmtDay(s.key, i18n.language) });
            };
            return (
              <g key={s.key}>
                {path && <path d={path} fill="var(--lc-pine)" opacity={hover && hover !== s.key ? 0.55 : 1} />}
                <rect
                  x={pad.left + slot * i}
                  y={pad.top}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${fmtDay(s.key, i18n.language)}: ${t('stats.cards', { count: s.count })}`}
                  onPointerEnter={show}
                  onFocus={show}
                  onPointerLeave={() => (setTip(null), setHover(null))}
                  onBlur={() => (setTip(null), setHover(null))}
                />
                {i % 7 === series.length % 7 && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--lc-muted)">
                    {fmtDay(s.key, i18n.language, { day: 'numeric', month: 'numeric' })}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={pad.left} x2={width - pad.right} y1={y(goal)} y2={y(goal)} stroke="var(--lc-ochre)" strokeWidth={1.5} />
          <text x={width - pad.right} y={y(goal) - 4} textAnchor="end" fontSize="11" fill="var(--lc-muted)">
            {t('stats.goalLine', { count: goal })}
          </text>
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

// --- Card maturity per deck (segmented bars) ---------------------------------------

const STAGES: CardStage[] = ['new', 'learning', 'young', 'mature'];
const STAGE_FILL: Record<CardStage, string> = {
  new: 'var(--lc-seq-0)',
  learning: 'var(--lc-seq-1)',
  young: 'var(--lc-seq-3)',
  mature: 'var(--lc-seq-4)',
};

function MaturityRow({ name, counts }: { name: string; counts: Record<CardStage, number> }) {
  const { t } = useTranslation();
  const total = STAGES.reduce((n, s) => n + counts[s], 0);
  return (
    <li className="grid gap-1.5 py-2.5 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-4">
      <span className="truncate font-semibold">{name}</span>
      <div>
        <div
          className="flex h-3 w-full gap-[2px] overflow-hidden rounded-[6px]"
          role="img"
          aria-label={STAGES.map((s) => `${t(`stage.${s}`)} ${counts[s]}`).join(', ')}
        >
          {total === 0 && <span className="h-full w-full" style={{ background: 'var(--lc-seq-0)' }} />}
          {STAGES.filter((s) => counts[s] > 0).map((s) => (
            <span
              key={s}
              className="h-full"
              style={{ width: `${(counts[s] / total) * 100}%`, background: STAGE_FILL[s] }}
              title={`${t(`stage.${s}`)}: ${counts[s]}`}
            />
          ))}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted tabular-nums">
          {STAGES.map((s) => (
            <span key={s}>
              {t(`stage.${s}`)} {counts[s]}
            </span>
          ))}
        </div>
      </div>
    </li>
  );
}

// --- Often-missed cards ---------------------------------------------------------------

function ProblemCards({ decks }: { decks: DeckWithCounts[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const performance = useCardPerformance();
  const cards = useLiveQuery(() => db.cards.toArray(), []);
  if (!performance || !cards) return null;

  const byId = new Map(cards.map((c) => [c.id, c]));
  const deckName = new Map(decks.map((d) => [d.id, d.group ? `${d.group} / ${d.name}` : d.name]));
  const list = problemList(performance).filter((p) => byId.has(p.cardId));
  const shown = list.slice(0, 25);

  const practice = async () => {
    const deckIds = [...new Set(list.map((p) => byId.get(p.cardId)!.deckId))];
    await preparePractice(deckIds, 'problem');
    navigate('/study');
  };

  return (
    <section className="panel mb-8 p-5" aria-labelledby="problem-cards">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="problem-cards" className="text-lg font-bold">
            {t('problems.title')}
          </h2>
          <p className="text-sm text-muted">{t('problems.hint')}</p>
        </div>
        {list.length > 0 && (
          <button className="btn-primary btn-sm" onClick={practice}>
            <Play {...ICON} />
            {t('problems.practice', { count: list.length })}
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <p className="mt-4 text-muted">{t('problems.none')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {shown.map((p) => {
            const card = byId.get(p.cardId)!;
            return (
              <li key={p.cardId} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[1fr_10rem_auto]">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{card.front}</div>
                  <div className="truncate text-sm text-muted">{deckName.get(card.deckId)}</div>
                </div>
                <div
                  className="order-last col-span-2 h-2 overflow-hidden rounded-sm bg-clay-soft sm:order-none sm:col-span-1"
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(p.missRate * 100)}
                  aria-label={t('problems.missRate')}
                >
                  <div className="h-full rounded-sm bg-clay" style={{ width: `${p.missRate * 100}%` }} />
                </div>
                <span className="text-sm text-muted tabular-nums">
                  {t('problems.missedOf', { misses: p.recentMisses, count: p.recentAnswers })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > shown.length && <p className="mt-2 text-sm text-muted">{t('problems.more', { count: list.length - shown.length })}</p>}
    </section>
  );
}

// --- Page ----------------------------------------------------------------------------

export function StatsPage() {
  const { t } = useTranslation();
  const settings = useSettings();
  const progress = useProgress();
  const library = useLibrary();

  const extra = useLiveQuery(async () => {
    const since = Date.now() - 30 * 86_400_000;
    const recent = await db.reviews.where('at').above(since).toArray();
    const graded = recent.filter((r) => r.mode === 'review' && !r.isNew);
    const retention = graded.length ? Math.round((graded.filter((r) => r.correct).length / graded.length) * 100) : null;
    const today = dayKey(Date.now(), settings.dayStartHour);
    const tomorrowEnd = dayStart(addDays(today, 2), settings.dayStartHour);
    const todayEnd = dayStart(addDays(today, 1), settings.dayStartHour);
    const dueTomorrow = await db.srs.where('due').between(todayEnd, tomorrowEnd).count();
    const [cards, srs] = await Promise.all([db.cards.toArray(), db.srs.toArray()]);
    const byCard = new Map<string, (typeof srs)[number]>();
    for (const r of srs) {
      const prev = byCard.get(r.cardId);
      if (!prev || r.dir === 'forward') byCard.set(r.cardId, r);
    }
    const maturity = new Map<string, Record<CardStage, number>>();
    for (const c of cards) {
      if (c.suspended) continue;
      const m = maturity.get(c.deckId) ?? { new: 0, learning: 0, young: 0, mature: 0 };
      m[stageOf(byCard.get(c.id))]++;
      maturity.set(c.deckId, m);
    }
    return { retention, dueTomorrow, maturity, practiceCount: recent.filter((r) => r.mode === 'practice').length };
  }, [settings.dayStartHour]);

  const series = useMemo(() => {
    if (!progress) return [];
    return Array.from({ length: 30 }, (_, i) => {
      const key = addDays(progress.today, i - 29);
      return { key, count: progress.counts.get(key) ?? 0 };
    });
  }, [progress]);

  if (!progress || !library || !extra) return null;

  if (progress.totalReviews === 0) {
    return (
      <>
        <PageHeader title={t('stats.title')} />
        <EmptyState icon={<BarChart3 size={44} strokeWidth={2.2} />} title={t('stats.emptyTitle')}>
          {t('stats.emptyText')}
        </EmptyState>
      </>
    );
  }

  const tiles = [
    { label: t('stats.currentStreak'), value: t('stats.daysValue', { count: progress.current }) },
    { label: t('stats.longestStreak'), value: t('stats.daysValue', { count: progress.longest }) },
    { label: t('stats.totalReviews'), value: progress.totalReviews.toLocaleString() },
    { label: t('stats.retention'), value: extra.retention === null ? '–' : `${extra.retention}%` },
    { label: t('stats.dueTomorrow'), value: extra.dueTomorrow.toLocaleString() },
  ];

  return (
    <>
      <PageHeader title={t('stats.title')} />

      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((tile) => (
          <div key={tile.label} className="panel p-4">
            <div className="text-sm text-muted">{tile.label}</div>
            <div className="mt-1 text-2xl font-semibold">{tile.value}</div>
          </div>
        ))}
      </section>

      <section className="panel mb-8 p-5">
        <h2 className="text-lg font-bold">{t('stats.daily')}</h2>
        <p className="mb-4 text-sm text-muted">{t('stats.dailyHint')}</p>
        <DailyColumns series={series} goal={progress.goal} />
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-muted">{t('stats.showTable')}</summary>
          <table className="mt-2 w-full max-w-sm text-left">
            <thead>
              <tr className="text-muted">
                <th className="py-1 font-semibold">{t('stats.day')}</th>
                <th className="py-1 text-right font-semibold">{t('stats.cardsHeader')}</th>
              </tr>
            </thead>
            <tbody>
              {[...series].reverse().map((s) => (
                <tr key={s.key} className="border-t border-line">
                  <td className="py-1">{fmtDay(s.key, navigator.language)}</td>
                  <td className="py-1 text-right tabular-nums">{s.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <section className="panel mb-8 p-5">
        <h2 className="text-lg font-bold">{t('stats.activity')}</h2>
        <p className="mb-4 text-sm text-muted">{t('stats.activityHint', { count: progress.goal })}</p>
        <Heatmap counts={progress.counts} today={progress.today} goal={progress.goal} />
      </section>

      <ProblemCards decks={library.decks} />

      <section className="panel p-5">
        <h2 className="text-lg font-bold">{t('stats.maturity')}</h2>
        <p className="text-sm text-muted">{t('stats.maturityHint')}</p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {STAGES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-[2px] border border-line" style={{ background: STAGE_FILL[s] }} />
              {t(`stage.${s}`)}
            </span>
          ))}
        </div>
        <ul className="mt-2 divide-y divide-line">
          {library.decks.map((d) => (
            <MaturityRow key={d.id} name={d.group ? `${d.group} / ${d.name}` : d.name} counts={extra.maturity.get(d.id) ?? { new: 0, learning: 0, young: 0, mature: 0 }} />
          ))}
        </ul>
      </section>
    </>
  );
}
