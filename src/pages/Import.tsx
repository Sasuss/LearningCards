import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckCircle2, Cloud, ExternalLink, FileArchive, Files, FolderOpen, Image as ImageIcon, Music, Video } from 'lucide-react';
import { db, type MediaKind } from '../db/schema';
import { buildPlan, defaultPlanOptions, markDuplicates } from '../import/plan';
import { canPlay, formatBytes } from '../import/media';
import { hasNumberPrefix, cleanTitle, stripExtension, baseName } from '../import/deriveTitle';
import { commitImport, type ImportProgress, type ImportResult, type OnExisting } from '../import/commit';
import { isZipFile, scanZip } from '../import/sources/zip';
import { filesFromDirectoryInput, filesFromDrop, scanFiles } from '../import/sources/files';
import type { ImportPlan, PlanOptions, ScannedSource } from '../import/types';
import { restoreBackup } from '../backup/backup';
import { ICON, PageHeader, ProgressBar, Segmented, Toggle } from '../components/ui';
import { studyLink } from './Home';

type Phase = 'pick' | 'scanning' | 'preview' | 'importing' | 'done' | 'backup';

const KIND_ICON: Record<MediaKind, typeof Video> = { video: Video, audio: Music, image: ImageIcon };

function DropZone({ onFiles, children }: { onFiles: (dt: DataTransfer) => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(e.dataTransfer);
      }}
      className={`rounded-card border-2 border-dashed px-6 py-10 text-center transition-colors ${
        over ? 'border-pine bg-pine-soft' : 'border-line bg-surface'
      }`}
    >
      {children}
    </div>
  );
}

export function ImportPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const decks = useLiveQuery(() => db.decks.orderBy('name').toArray(), []);

  const [phase, setPhase] = useState<Phase>('pick');
  const [error, setError] = useState('');
  const [scan, setScan] = useState<ScannedSource | null>(null);
  const [options, setOptions] = useState<PlanOptions>({ splitByFolder: true, stripNumbers: false });
  const [titleEdits, setTitleEdits] = useState<Record<string, string>>({});
  const [includeEdits, setIncludeEdits] = useState<Record<string, boolean>>({});
  const [deckEdits, setDeckEdits] = useState<Record<string, { name?: string; group?: string }>>({});
  const [target, setTarget] = useState<'new' | 'merge'>(params.get('deck') ? 'merge' : 'new');
  const [mergeDeckId, setMergeDeckId] = useState(params.get('deck') ?? '');
  const [onExisting, setOnExisting] = useState<OnExisting>('replace');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [space, setSpace] = useState<{ usage: number; quota: number } | null>(null);
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupMsg, setBackupMsg] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setSpace({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, [phase]);

  useEffect(() => {
    if (!mergeDeckId && decks?.length) setMergeDeckId(decks[0].id);
  }, [decks, mergeDeckId]);

  const plan: ImportPlan | null = useMemo(() => {
    if (!scan) return null;
    const p = buildPlan(scan, options);
    for (const d of p.decks) {
      const edit = deckEdits[d.key];
      if (edit?.name !== undefined) d.name = edit.name;
      if (edit?.group !== undefined) d.group = edit.group || undefined;
      for (const c of d.cards) if (titleEdits[c.key] !== undefined) c.title = titleEdits[c.key];
      markDuplicates(d.cards);
      for (const c of d.cards) if (includeEdits[c.key] !== undefined) c.include = includeEdits[c.key];
    }
    return p;
  }, [scan, options, titleEdits, includeEdits, deckEdits]);

  const anyNumbered = useMemo(
    () => !!scan?.items.some((i) => hasNumberPrefix(cleanTitle(stripExtension(baseName(i.path))))),
    [scan],
  );

  const startScan = async (fn: () => Promise<ScannedSource>) => {
    setError('');
    setPhase('scanning');
    try {
      const s = await fn();
      if (s.isBackup) {
        setPhase('backup');
        return;
      }
      if (!s.name) s.name = t('import.newDeckName');
      if (s.items.length === 0 && !s.manifest) {
        setError(t('import.noMedia', { count: s.skipped.length }));
        setPhase('pick');
        return;
      }
      setScan(s);
      setOptions(defaultPlanOptions(s));
      setTitleEdits({});
      setIncludeEdits({});
      setDeckEdits({});
      setPhase('preview');
    } catch (e) {
      setError(errorText(e));
      setPhase('pick');
    }
  };

  const errorText = (e: unknown): string => {
    if (e instanceof Error && /zip|signature|end of central/i.test(e.message)) return t('import.badZip');
    return t('import.failed', { message: e instanceof Error ? e.message : String(e) });
  };

  const onZip = (file: File | undefined) => {
    if (!file) return;
    setBackupFile(file);
    void startScan(() => scanZip(file));
  };

  const onDrop = async (dt: DataTransfer) => {
    const dropped = await filesFromDrop(dt);
    if (dropped.files.length === 1 && isZipFile(dropped.files[0].file)) return onZip(dropped.files[0].file);
    void startScan(async () =>
      scanFiles(dropped.files, dropped.folderName ? 'folder' : 'files', dropped.folderName ?? t('import.newDeckName')),
    );
  };

  const runImport = async () => {
    if (!plan) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('importing');
    await navigator.storage?.persist?.().catch(() => false);
    try {
      const res = await commitImport(
        plan,
        target === 'merge' && singleDeck ? { mode: 'merge', deckId: mergeDeckId } : { mode: 'new' },
        onExisting,
        setProgress,
        controller.signal,
      );
      setResult(res);
      setPhase('done');
    } catch (e) {
      setError(errorText(e));
      setPhase('preview');
    }
  };

  const reset = () => {
    setScan(null);
    setResult(null);
    setProgress(null);
    setError('');
    setBackupMsg('');
    setPhase('pick');
  };

  const singleDeck = (plan?.decks.length ?? 0) === 1;
  const count = plan?.decks.reduce((n, d) => n + d.cards.filter((c) => c.include).length, 0) ?? 0;
  const bytes = plan?.decks.reduce((n, d) => n + d.cards.reduce((m, c) => m + (c.include && c.item ? c.item.size : 0), 0), 0) ?? 0;
  const lowSpace = space && space.quota > 0 && bytes > (space.quota - space.usage) * 0.9;

  // --- Pick a source ---------------------------------------------------------
  if (phase === 'pick' || phase === 'scanning') {
    const busy = phase === 'scanning';
    return (
      <>
        <PageHeader title={t('import.title')} subtitle={t('import.subtitle')} />
        {error && (
          <div role="alert" className="mb-4 flex gap-2 rounded-md border border-danger bg-clay-soft p-3 text-ink">
            <AlertTriangle {...ICON} className="mt-0.5 shrink-0 text-danger" />
            <span>{error}</span>
          </div>
        )}
        <DropZone onFiles={onDrop}>
          {busy ? (
            <p className="font-semibold">{t('import.scanning')}</p>
          ) : (
            <>
              <p className="font-display text-xl font-semibold">{t('import.dropHere')}</p>
              <p className="mt-1 text-muted">{t('import.dropHint')}</p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <label className="btn-primary cursor-pointer">
                  <FileArchive {...ICON} />
                  {t('import.chooseZip')}
                  <input
                    ref={zipInput}
                    type="file"
                    accept=".zip,application/zip"
                    className="sr-only"
                    onChange={(e) => {
                      onZip(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="btn-secondary cursor-pointer">
                  <FolderOpen {...ICON} />
                  {t('import.chooseFolder')}
                  <input
                    ref={folderInput}
                    type="file"
                    className="sr-only"
                    {...({ webkitdirectory: '', directory: '' } as object)}
                    onChange={(e) => {
                      if (!e.target.files?.length) return;
                      const { files, name } = filesFromDirectoryInput(e.target.files);
                      e.target.value = '';
                      void startScan(async () => scanFiles(files, 'folder', name));
                    }}
                  />
                </label>
                <label className="btn-secondary cursor-pointer">
                  <Files {...ICON} />
                  {t('import.chooseFiles')}
                  <input
                    type="file"
                    multiple
                    accept="video/*,audio/*,image/*,.mov,.m4v,.mkv"
                    className="sr-only"
                    onChange={(e) => {
                      const list = [...(e.target.files ?? [])];
                      if (!list.length) return;
                      void startScan(async () => scanFiles(list.map((file) => ({ path: file.name, file })), 'files', t('import.newDeckName')));
                    }}
                  />
                </label>
              </div>
            </>
          )}
        </DropZone>

        <section className="panel mt-6 p-5" aria-labelledby="onedrive-title">
          <h2 id="onedrive-title" className="flex items-center gap-2 text-lg font-bold">
            <Cloud {...ICON} />
            {t('onedrive.title')}
          </h2>
          <p className="mt-1 text-muted">{t('onedrive.subtitle')}</p>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2">
            <li className="flex flex-col rounded-md border border-line p-4">
              <h3 className="font-semibold">{t('onedrive.syncedTitle')}</h3>
              <p className="mt-1 flex-1 text-sm text-muted">{t('onedrive.syncedText')}</p>
              <div className="mt-3">
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => folderInput.current?.click()}>
                  <FolderOpen {...ICON} />
                  {t('import.chooseFolder')}
                </button>
              </div>
            </li>
            <li className="flex flex-col rounded-md border border-line p-4">
              <h3 className="font-semibold">{t('onedrive.webTitle')}</h3>
              <p className="mt-1 flex-1 text-sm text-muted">{t('onedrive.webText')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href="https://onedrive.live.com/" target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm">
                  <ExternalLink {...ICON} />
                  {t('onedrive.open')}
                </a>
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => zipInput.current?.click()}>
                  <FileArchive {...ICON} />
                  {t('import.chooseZip')}
                </button>
              </div>
            </li>
          </ol>
          <p className="mt-3 text-sm text-muted">{t('onedrive.phoneTip')}</p>
        </section>
      </>
    );
  }

  // --- Backup zip ------------------------------------------------------------
  if (phase === 'backup') {
    return (
      <>
        <PageHeader title={t('import.title')} />
        <div className="panel p-5">
          <h2 className="text-lg font-bold">{t('import.backupFound')}</h2>
          <p className="mt-1 text-muted">{t('import.backupText')}</p>
          {backupMsg ? (
            <p className="mt-4 font-semibold text-pine">{backupMsg}</p>
          ) : (
            <div className="mt-4 flex gap-2">
              <button
                className="btn-primary"
                onClick={async () => {
                  if (!backupFile) return;
                  setBackupMsg(t('settings.restoring'));
                  try {
                    const r = await restoreBackup(backupFile, 'merge');
                    setBackupMsg(t('settings.restored', { decks: t('common.decks', { count: r.decks }), cards: t('deck.cardCount', { count: r.cards }) }));
                  } catch (e) {
                    setBackupMsg(errorText(e));
                  }
                }}
              >
                {t('import.restoreMerge')}
              </button>
              <button className="btn-secondary" onClick={reset}>
                {t('common.cancel')}
              </button>
            </div>
          )}
          {backupMsg && (
            <Link to="/" className="btn-secondary mt-4">
              {t('deck.backToLibrary')}
            </Link>
          )}
        </div>
      </>
    );
  }

  // --- Importing / done --------------------------------------------------------
  if (phase === 'importing' || phase === 'done') {
    return (
      <>
        <PageHeader title={t('import.title')} />
        <div className="panel p-5">
          {phase === 'importing' && progress && (
            <>
              <p className="font-semibold">{t('import.progress', { done: progress.done, total: progress.total })}</p>
              <p className="mb-3 truncate text-sm text-muted">{progress.current}</p>
              <ProgressBar value={progress.bytesDone || progress.done} max={progress.bytesTotal || progress.total} label={t('import.title')} />
              <p className="mt-2 text-sm text-muted tabular-nums">
                {formatBytes(progress.bytesDone)} / {formatBytes(progress.bytesTotal)}
              </p>
              <button className="btn-secondary btn-sm mt-4" onClick={() => abortRef.current?.abort()}>
                {t('import.stop')}
              </button>
            </>
          )}
          {phase === 'done' && result && (
            <>
              <h2 className="flex items-center gap-2 text-lg font-bold text-pine">
                <CheckCircle2 {...ICON} />
                {t('import.doneTitle')}
              </h2>
              <p className="mt-1">
                {t('import.doneAdded', { count: result.added })}
                {result.updated > 0 && ` ${t('import.doneUpdated', { count: result.updated })}`}
                {result.skipped > 0 && ` ${t('import.doneSkipped', { count: result.skipped })}`}
              </p>
              {result.failed.length > 0 && (
                <div className="mt-3 rounded-md bg-clay-soft p-3 text-sm">
                  <p className="font-semibold">{t('import.doneFailed', { count: result.failed.length })}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {result.failed.slice(0, 20).map((f) => (
                      <li key={f.title}>
                        {f.title}: {f.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-5 flex flex-wrap gap-2">
                <Link to={studyLink(result.deckIds)} className="btn-primary">
                  {t('import.studyNow')}
                </Link>
                {result.deckIds.length === 1 && (
                  <Link to={`/deck/${result.deckIds[0]}`} className="btn-secondary">
                    {t('import.openDeck')}
                  </Link>
                )}
                <button className="btn-secondary" onClick={reset}>
                  {t('import.importMore')}
                </button>
              </div>
            </>
          )}
        </div>
      </>
    );
  }

  // --- Preview -----------------------------------------------------------------
  if (!plan || !scan) return null;
  return (
    <>
      <PageHeader
        title={t('import.previewTitle')}
        subtitle={`${scan.name} · ${t('deck.cardCount', { count })} · ${t('common.decks', { count: plan.decks.length })} · ${formatBytes(bytes)}`}
      />
      {error && (
        <div role="alert" className="mb-4 rounded-md border border-danger bg-clay-soft p-3">
          {error}
        </div>
      )}

      <section className="panel mb-6 space-y-4 p-5">
        {plan.hasSubfolders && (
          <Toggle
            checked={options.splitByFolder}
            onChange={(v) => {
              setOptions({ ...options, splitByFolder: v });
              setDeckEdits({});
            }}
            label={t('import.splitByFolder')}
            hint={t('import.splitByFolderHint')}
          />
        )}
        {anyNumbered && (
          <Toggle
            checked={options.stripNumbers}
            onChange={(v) => {
              setOptions({ ...options, stripNumbers: v });
              setTitleEdits({});
            }}
            label={t('import.stripNumbers')}
            hint={t('import.stripNumbersHint')}
          />
        )}
        {singleDeck && decks?.length ? (
          <div>
            <span className="label">{t('import.target')}</span>
            <Segmented
              name="target"
              stacked
              value={target}
              onChange={setTarget}
              options={[
                { value: 'new', label: t('import.newDeck') },
                { value: 'merge', label: t('import.existingDeck'), hint: t('import.existingDeckHint') },
              ]}
            />
          </div>
        ) : (
          <p className="text-muted">{t('import.createsDecks', { count: plan.decks.length })}</p>
        )}
        {singleDeck && target === 'merge' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="merge-deck">
                {t('import.chooseDeck')}
              </label>
              <select id="merge-deck" className="field" value={mergeDeckId} onChange={(e) => setMergeDeckId(e.target.value)}>
                {decks?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.group ? `${d.group} / ${d.name}` : d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="label">{t('import.whenExists')}</span>
              <Segmented
                name="existing"
                value={onExisting}
                onChange={setOnExisting}
                options={[
                  { value: 'replace', label: t('import.replace') },
                  { value: 'skip', label: t('import.skip') },
                ]}
              />
            </div>
          </div>
        )}
      </section>

      <div className="space-y-6">
        {plan.decks.map((deck) => (
          <section key={deck.key} className="panel overflow-hidden">
            {(target === 'new' || !singleDeck) && (
              <div className="grid gap-3 border-b border-line bg-sunken/50 p-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor={`dn-${deck.key}`}>
                    {t('deck.name')}
                  </label>
                  <input
                    id={`dn-${deck.key}`}
                    className="field"
                    value={deck.name}
                    onChange={(e) => setDeckEdits({ ...deckEdits, [deck.key]: { ...deckEdits[deck.key], name: e.target.value } })}
                  />
                </div>
                <div>
                  <label className="label" htmlFor={`dg-${deck.key}`}>
                    {t('deck.group')}
                  </label>
                  <input
                    id={`dg-${deck.key}`}
                    className="field"
                    value={deck.group ?? ''}
                    placeholder={t('deck.groupPlaceholder')}
                    onChange={(e) => setDeckEdits({ ...deckEdits, [deck.key]: { ...deckEdits[deck.key], group: e.target.value } })}
                  />
                </div>
              </div>
            )}
            <ul>
              {deck.cards.map((c) => {
                const Icon = c.kind ? KIND_ICON[c.kind] : null;
                const playable = !c.kind || !c.mimeType || canPlay(c.kind, c.mimeType);
                return (
                  <li key={c.key} className="flex items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-[var(--lc-pine)]"
                      checked={c.include}
                      aria-label={t('import.include', { name: c.title })}
                      onChange={(e) => setIncludeEdits({ ...includeEdits, [c.key]: e.target.checked })}
                    />
                    {Icon && <Icon size={18} strokeWidth={2.4} className="shrink-0 text-muted" />}
                    <input
                      className="field min-w-0 flex-1 py-1"
                      value={c.title}
                      aria-label={t('card.front')}
                      onChange={(e) => setTitleEdits({ ...titleEdits, [c.key]: e.target.value })}
                    />
                    <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                      {c.duplicate && <span className="chip bg-ochre-soft text-ochre">{t('import.duplicate')}</span>}
                      {!playable && <span className="chip bg-clay-soft text-clay">{t('import.mayNotPlay')}</span>}
                    </div>
                    <span className="w-16 shrink-0 text-right text-sm text-muted tabular-nums">
                      {c.item ? formatBytes(c.item.size) : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {scan.skipped.length > 0 && (
        <details className="mt-4 text-sm text-muted">
          <summary className="cursor-pointer font-semibold">{t('import.skippedFiles', { count: scan.skipped.length })}</summary>
          <ul className="mt-2 list-disc pl-5">
            {scan.skipped.slice(0, 100).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </details>
      )}

      {lowSpace && (
        <p role="alert" className="mt-4 rounded-md bg-clay-soft p-3 text-sm">
          {t('import.lowSpace', { free: formatBytes(Math.max(0, space!.quota - space!.usage)) })}
        </p>
      )}

      <div className="sticky bottom-20 mt-6 flex justify-end gap-2 rounded-card border border-line bg-surface p-3 md:bottom-4">
        <button className="btn-secondary" onClick={reset}>
          {t('common.cancel')}
        </button>
        <button className="btn-primary" disabled={count === 0 || (target === 'merge' && singleDeck && !mergeDeckId)} onClick={runImport}>
          {t('import.importCards', { count })}
        </button>
      </div>
    </>
  );
}
