import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, ArrowLeft, Download, Pencil, Play, Plus, Search, Upload } from 'lucide-react';
import { db, type Card, type SrsRecord } from '../db/schema';
import { deleteDeck, resetDeckProgress, updateDeck } from '../db/repo';
import { useSettings, type Settings } from '../db/settings';
import { endOfStudyDay, useCardPerformance } from '../hooks/data';
import type { CardPerformance } from '../stats/problems';
import { stageOf } from '../study/fsrs';
import { downloadBlob, exportDeck } from '../backup/backup';
import { normalizeTitle } from '../import/deriveTitle';
import { CardEditor } from '../components/CardEditor';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DeckDialog } from '../components/DeckDialog';
import { CardMedia } from '../components/CardMedia';
import { FlipCard } from '../components/FlipCard';
import { EmptyState, ICON, PageHeader, Segmented } from '../components/ui';
import { studyLink } from './Home';

function CardStatus({ records, suspended, dueBy }: { records: SrsRecord[]; suspended: boolean; dueBy: number }) {
  const { t } = useTranslation();
  if (suspended) return <span className="chip bg-sunken text-muted">{t('card.suspended')}</span>;
  if (records.length === 0) return <span className="chip bg-sky/15 text-sky">{t('stage.new')}</span>;
  const soonest = records.reduce((a, b) => (a.due <= b.due ? a : b));
  const stage = stageOf(soonest);
  if (soonest.due <= dueBy) return <span className="chip bg-pine-soft text-pine">{t('stage.due')}</span>;
  if (stage === 'learning') return <span className="chip bg-ochre-soft text-ochre">{t('stage.learning')}</span>;
  const days = Math.max(1, Math.round((soonest.due - Date.now()) / 86_400_000));
  return <span className="chip bg-sunken text-muted">{t('stage.inDays', { count: days })}</span>;
}

export function ProblemBadge() {
  const { t } = useTranslation();
  return (
    <span className="chip bg-clay-soft text-clay">
      <AlertTriangle size={12} strokeWidth={2.6} />
      {t('problems.badge')}
    </span>
  );
}

/** A deck tile that flips: the word on the front, the sign (or back text) on the back. */
function CardTile({
  card,
  records,
  dueBy,
  perf,
  settings,
  onEdit,
  index,
}: {
  index: number;
  card: Card;
  records: SrsRecord[];
  dueBy: number;
  perf?: CardPerformance;
  settings: Settings;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  const [flipped, setFlipped] = useState(false);
  const [seen, setSeen] = useState(false);
  const hasMedia = !!(card.mediaId && card.mediaKind);

  const front = (
    <div className="flex h-full flex-col p-3">
      <div className="flex flex-1 items-center justify-center px-6">
        <span className="line-clamp-3 text-center font-display text-xl font-semibold break-words">{card.front}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <CardStatus records={records} suspended={!!card.suspended} dueBy={dueBy} />
        {perf?.problem && <ProblemBadge />}
      </div>
    </div>
  );

  const back = (
    <div className="flex h-full flex-col p-2">
      {hasMedia ? (
        seen && (
          <CardMedia
            bare
            fill
            active={flipped}
            videoClickPauses={false}
            mediaId={card.mediaId!}
            kind={card.mediaKind!}
            prefs={{ ...settings, autoplay: true, loop: true }}
          />
        )
      ) : (
        <div className="flex flex-1 items-center justify-center p-3 text-center whitespace-pre-wrap">{card.back || '–'}</div>
      )}
      {perf && perf.recentAnswers > 0 && (
        <p className="shrink-0 pt-1.5 text-center text-xs text-muted">
          {t('problems.missedOf', { misses: perf.recentMisses, count: perf.recentAnswers })}
        </p>
      )}
    </div>
  );

  return (
    <div className="rise-in relative" style={{ '--i': index } as CSSProperties}>
      <FlipCard
        flipped={flipped}
        onFlip={() => {
          setFlipped((f) => !f);
          setSeen(true);
        }}
        label={t('deck.tileLabel', { name: card.front })}
        className="aspect-[4/3]"
        front={front}
        back={back}
      />
      <button
        type="button"
        onClick={onEdit}
        className="btn-ghost btn-sm absolute top-1.5 right-1.5 bg-surface/85 px-1.5 text-muted hover:text-ink"
        aria-label={t('card.editNamed', { name: card.front })}
        title={t('card.edit')}
      >
        <Pencil size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}

export function DeckPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settings = useSettings();
  const deck = useLiveQuery(() => db.decks.get(id), [id], null);
  const cards = useLiveQuery(() => db.cards.where('deckId').equals(id).sortBy('order'), [id]);
  const srs = useLiveQuery(() => db.srs.where('deckId').equals(id).toArray(), [id]);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'all' | 'problem'>('all');
  const performance = useCardPerformance();
  const [editing, setEditing] = useState<Card | null | undefined>(undefined);
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'reset' | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const srsByCard = useMemo(() => {
    const m = new Map<string, SrsRecord[]>();
    for (const r of srs ?? []) m.set(r.cardId, [...(m.get(r.cardId) ?? []), r]);
    return m;
  }, [srs]);

  const problemCount = useMemo(() => (cards ?? []).filter((c) => performance?.get(c.id)?.problem).length, [cards, performance]);

  const filtered = useMemo(() => {
    const q = normalizeTitle(query);
    let list = cards ?? [];
    if (show === 'problem') list = list.filter((c) => performance?.get(c.id)?.problem);
    if (!q) return list;
    return list.filter((c) => normalizeTitle(`${c.front} ${c.back ?? ''} ${c.notes ?? ''}`).includes(q));
  }, [cards, query, show, performance]);

  if (deck === undefined) {
    return (
      <EmptyState icon={<Search size={40} />} title={t('deck.notFound')}>
        <Link to="/" className="btn-secondary mt-4">
          {t('deck.backToLibrary')}
        </Link>
      </EmptyState>
    );
  }
  if (deck === null || !cards) return null;

  const dueBy = endOfStudyDay(Date.now(), settings.dayStartHour);

  const runExport = async () => {
    setExporting(t('deck.exporting', { done: 0, total: cards.length }));
    try {
      const { blob, filename } = await exportDeck(deck.id, (done, total) => setExporting(t('deck.exporting', { done, total })));
      downloadBlob(blob, filename);
    } finally {
      setExporting(null);
    }
  };

  return (
    <>
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft size={16} strokeWidth={2.4} />
        {t('nav.library')}
      </Link>
      <PageHeader
        title={deck.name}
        subtitle={[deck.group, t('deck.cardCount', { count: cards.length })].filter(Boolean).join(' · ')}
        actions={
          <>
            <Link to={studyLink([deck.id])} className={`btn-primary ${cards.length ? '' : 'pointer-events-none opacity-50'}`}>
              <Play {...ICON} />
              {t('home.study')}
            </Link>
            <button className="btn-secondary" onClick={() => setEditing(null)}>
              <Plus {...ICON} />
              {t('card.add')}
            </button>
            <Link to={`/import?deck=${deck.id}`} className="btn-secondary">
              <Upload {...ICON} />
              {t('deck.importMore')}
            </Link>
          </>
        }
      />

      {cards.length === 0 ? (
        <EmptyState icon={<Upload size={40} strokeWidth={2.2} />} title={t('deck.emptyTitle')}>
          <p>{t('deck.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm">
              <Search size={18} strokeWidth={2.4} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                type="search"
                className="field pl-9"
                placeholder={t('deck.search')}
                aria-label={t('deck.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {(problemCount > 0 || show === 'problem') && (
              <Segmented
                name="show"
                value={show}
                onChange={setShow}
                options={[
                  { value: 'all', label: t('deck.showAll') },
                  { value: 'problem', label: t('problems.filter', { count: problemCount }) },
                ]}
              />
            )}
          </div>
          <p className="mb-3 text-sm text-muted">{t('deck.flipHint')}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filtered.map((c, i) => (
              <CardTile
                key={c.id}
                index={i}
                card={c}
                records={srsByCard.get(c.id) ?? []}
                dueBy={dueBy}
                perf={performance?.get(c.id)}
                settings={settings}
                onEdit={() => setEditing(c)}
              />
            ))}
          </div>
          {filtered.length === 0 && <p className="py-8 text-center text-muted">{t('deck.noMatches')}</p>}
        </>
      )}

      <section className="mt-12 border-t border-line pt-6">
        <h2 className="mb-3 text-sm font-bold tracking-wide text-muted uppercase">{t('deck.manage')}</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary btn-sm" onClick={() => setRenaming(true)}>
            {t('deck.rename')}
          </button>
          <button className="btn-secondary btn-sm" onClick={runExport} disabled={!!exporting || cards.length === 0}>
            <Download {...ICON} />
            {exporting ?? t('deck.export')}
          </button>
          <button className="btn-secondary btn-sm" onClick={() => setConfirm('reset')} disabled={(srs?.length ?? 0) === 0}>
            {t('deck.resetProgress')}
          </button>
          <button className="btn-danger btn-sm" onClick={() => setConfirm('delete')}>
            {t('deck.delete')}
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">{t('deck.exportHint')}</p>
      </section>

      <CardEditor open={editing !== undefined} onClose={() => setEditing(undefined)} card={editing ?? null} deckId={deck.id} />
      <DeckDialog
        open={renaming}
        onClose={() => setRenaming(false)}
        title={t('deck.rename')}
        initial={{ name: deck.name, group: deck.group }}
        onSave={(name, group) => updateDeck(deck.id, { name, group })}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={t('deck.deleteTitle')}
        confirmLabel={t('deck.delete')}
        danger
        onConfirm={async () => {
          await deleteDeck(deck.id);
          navigate('/');
        }}
      >
        {t('deck.deleteText', { name: deck.name, count: cards.length })}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        title={t('deck.resetTitle')}
        confirmLabel={t('deck.resetProgress')}
        danger
        onConfirm={() => resetDeckProgress(deck.id)}
      >
        {t('deck.resetText')}
      </ConfirmDialog>
    </>
  );
}
