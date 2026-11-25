import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ShieldCheck, Upload } from 'lucide-react';
import { updateSettings, useSettings, type Settings } from '../db/settings';
import { wipeAllData } from '../db/repo';
import { formatBytes } from '../import/media';
import { downloadBlob, exportBackup, restoreBackup } from '../backup/backup';
import { setLanguage, setTheme, useTheme, type Language, type Theme } from '../ui/prefs';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SPEEDS } from '../components/CardMedia';
import { ICON, PageHeader, ProgressBar, Segmented, Toggle } from '../components/ui';

function Section({ id, title, children, hint }: { id?: string; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="panel scroll-mt-20 p-5">
      <h2 className="text-lg font-bold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function NumberSetting({
  id,
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(draft));
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setDraft(String(value));
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label htmlFor={id}>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        className="field w-24 text-right tabular-nums"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </div>
  );
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const settings = useSettings();
  const theme = useTheme();
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [backupStatus, setBackupStatus] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [keyDraft, setKeyDraft] = useState(settings.googleApiKey);

  useEffect(() => setKeyDraft(settings.googleApiKey), [settings.googleApiKey]);

  const refreshStorage = async () => {
    const est = await navigator.storage?.estimate?.();
    const persisted = (await navigator.storage?.persisted?.()) ?? false;
    setStorage({ usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
  };
  useEffect(() => {
    void refreshStorage();
  }, []);

  useEffect(() => {
    if (window.location.hash.endsWith('#drive')) document.getElementById('drive')?.scrollIntoView();
  }, []);

  const set = (patch: Partial<Settings>) => void updateSettings(patch);

  const runBackup = async () => {
    setBackupStatus(t('settings.backingUp', { done: 0, total: '…' }));
    try {
      const { blob, filename } = await exportBackup((done, total) => setBackupStatus(t('settings.backingUp', { done, total })));
      downloadBlob(blob, filename);
      setBackupStatus(t('settings.backupDone', { size: formatBytes(blob.size) }));
    } catch (e) {
      setBackupStatus(t('import.failed', { message: (e as Error).message }));
    }
  };

  const runRestore = async () => {
    if (!restoreFile) return;
    setBackupStatus(t('settings.restoring'));
    try {
      const r = await restoreBackup(restoreFile, restoreMode);
      setBackupStatus(t('settings.restored', { decks: t('common.decks', { count: r.decks }), cards: t('deck.cardCount', { count: r.cards }) }));
      setRestoreFile(null);
      void refreshStorage();
    } catch (e) {
      setBackupStatus((e as Error).message === 'not-a-backup' ? t('settings.notBackup') : t('import.failed', { message: (e as Error).message }));
    }
  };

  return (
    <>
      <PageHeader title={t('settings.title')} />
      <div className="space-y-6">
        <Section title={t('settings.appearance')}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t('settings.language')}</span>
            <Segmented<Language>
              name="language"
              value={i18n.language === 'cs' ? 'cs' : 'en'}
              onChange={setLanguage}
              options={[
                { value: 'en', label: 'English' },
                { value: 'cs', label: 'Čeština' },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t('settings.theme')}</span>
            <Segmented<Theme>
              name="theme"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: t('settings.themeSystem') },
                { value: 'light', label: t('settings.themeLight') },
                { value: 'dark', label: t('settings.themeDark') },
              ]}
            />
          </div>
        </Section>

        <Section title={t('settings.study')}>
          <NumberSetting id="goal" label={t('settings.dailyGoal')} hint={t('settings.dailyGoalHint')} value={settings.dailyGoal} min={1} max={1000} onChange={(dailyGoal) => set({ dailyGoal })} />
          <NumberSetting id="new" label={t('settings.newPerDay')} hint={t('settings.newPerDayHint')} value={settings.newPerDay} min={0} max={1000} onChange={(newPerDay) => set({ newPerDay })} />
          <NumberSetting id="rev" label={t('settings.maxReviews')} value={settings.maxReviewsPerDay} min={0} max={9999} onChange={(maxReviewsPerDay) => set({ maxReviewsPerDay })} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="daystart">
              <span className="block font-semibold">{t('settings.dayStart')}</span>
              <span className="block text-sm text-muted">{t('settings.dayStartHint')}</span>
            </label>
            <select id="daystart" className="field w-24" value={settings.dayStartHour} onChange={(e) => set({ dayStartHour: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                <option key={h} value={h}>{`${h}:00`}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t('settings.newOrder')}</span>
            <Segmented
              name="neworder"
              value={settings.newCardOrder}
              onChange={(newCardOrder) => set({ newCardOrder })}
              options={[
                { value: 'deck', label: t('settings.newOrderDeck') },
                { value: 'random', label: t('settings.newOrderRandom') },
              ]}
            />
          </div>
        </Section>

        <Section title={t('settings.video')}>
          <Toggle checked={settings.autoplay} onChange={(autoplay) => set({ autoplay })} label={t('settings.autoplay')} />
          <Toggle checked={settings.loop} onChange={(loop) => set({ loop })} label={t('settings.loop')} />
          <Toggle checked={settings.muted} onChange={(muted) => set({ muted })} label={t('settings.muted')} hint={t('settings.mutedHint')} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t('settings.speed')}</span>
            <Segmented
              name="speed"
              value={String(settings.playbackRate)}
              onChange={(v) => set({ playbackRate: Number(v) })}
              options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
            />
          </div>
        </Section>

        <Section id="drive" title={t('drive.title')} hint={t('settings.driveHint')}>
          <div>
            <label className="label" htmlFor="apikey">
              {t('settings.apiKey')}
            </label>
            <div className="flex gap-2">
              <input
                id="apikey"
                className="field font-mono text-sm"
                value={keyDraft}
                autoComplete="off"
                spellCheck={false}
                placeholder="AIza…"
                onChange={(e) => setKeyDraft(e.target.value)}
              />
              <button className="btn-secondary" disabled={keyDraft === settings.googleApiKey} onClick={() => set({ googleApiKey: keyDraft.trim() })}>
                {t('common.save')}
              </button>
            </div>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>{t('settings.driveStep1')}</li>
            <li>{t('settings.driveStep2')}</li>
            <li>{t('settings.driveStep3')}</li>
            <li>{t('settings.driveStep4')}</li>
          </ol>
        </Section>

        <Section title={t('settings.storage')} hint={t('settings.storageHint')}>
          {storage && storage.quota > 0 && (
            <div>
              <ProgressBar value={storage.usage} max={storage.quota} label={t('settings.storage')} />
              <p className="mt-1 text-sm text-muted tabular-nums">
                {t('settings.storageUsed', { used: formatBytes(storage.usage), quota: formatBytes(storage.quota) })}
              </p>
            </div>
          )}
          {storage?.persisted ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-pine">
              <ShieldCheck {...ICON} />
              {t('settings.persisted')}
            </p>
          ) : (
            <div>
              <button
                className="btn-secondary btn-sm"
                onClick={async () => {
                  await navigator.storage?.persist?.();
                  void refreshStorage();
                }}
              >
                <ShieldCheck {...ICON} />
                {t('settings.persist')}
              </button>
              <p className="mt-1 text-sm text-muted">{t('settings.persistHint')}</p>
            </div>
          )}
        </Section>

        <Section title={t('settings.backup')} hint={t('settings.backupHint')}>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={runBackup}>
              <Download {...ICON} />
              {t('settings.exportBackup')}
            </button>
            <label className="btn-secondary cursor-pointer">
              <Upload {...ICON} />
              {t('settings.chooseBackup')}
              <input type="file" accept=".zip,application/zip" className="sr-only" onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          {restoreFile && (
            <div className="rounded-md border border-line p-3">
              <p className="font-semibold break-all">{restoreFile.name}</p>
              <div className="mt-3">
                <Segmented
                  name="restore"
                  stacked
                  value={restoreMode}
                  onChange={setRestoreMode}
                  options={[
                    { value: 'merge', label: t('settings.restoreMerge'), hint: t('settings.restoreMergeHint') },
                    { value: 'replace', label: t('settings.restoreReplace'), hint: t('settings.restoreReplaceHint') },
                  ]}
                />
              </div>
              <button className="btn-primary mt-3" onClick={() => (restoreMode === 'replace' ? setConfirmRestore(true) : void runRestore())}>
                {t('settings.restore')}
              </button>
            </div>
          )}
          {backupStatus && (
            <p role="status" className="text-sm font-semibold">
              {backupStatus}
            </p>
          )}
        </Section>

        <Section title={t('settings.danger')}>
          <div>
            <button className="btn-danger" onClick={() => setConfirmWipe(true)}>
              {t('settings.wipe')}
            </button>
            <p className="mt-1 text-sm text-muted">{t('settings.wipeHint')}</p>
          </div>
        </Section>

        <p className="text-center text-sm text-muted">Learning Cards {__APP_VERSION__}</p>
      </div>

      <ConfirmDialog
        open={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        title={t('settings.wipeTitle')}
        confirmLabel={t('settings.wipe')}
        danger
        onConfirm={async () => {
          await wipeAllData();
          void refreshStorage();
        }}
      >
        {t('settings.wipeText')}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmRestore}
        onClose={() => setConfirmRestore(false)}
        title={t('settings.restoreReplace')}
        confirmLabel={t('settings.restore')}
        danger
        onConfirm={runRestore}
      >
        {t('settings.restoreReplaceConfirm')}
      </ConfirmDialog>
    </>
  );
}
