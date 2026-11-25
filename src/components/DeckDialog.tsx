import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { Dialog } from './ui';

/** Create or rename a deck (name + optional group). */
export function DeckDialog({
  open,
  onClose,
  onSave,
  initial,
  title,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (name: string, group: string) => void | Promise<void>;
  initial?: { name: string; group?: string };
  title: string;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const groups = useLiveQuery(async () => [...new Set((await db.decks.toArray()).map((d) => d.group).filter(Boolean))] as string[], []);

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? '');
      setGroup(initial?.group ?? '');
    }
  }, [open, initial?.name, initial?.group]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSave(name.trim(), group.trim());
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="deck-form" className="btn-primary" disabled={!name.trim()}>
            {t('common.save')}
          </button>
        </>
      }
    >
      <form id="deck-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="deck-name">
            {t('deck.name')}
          </label>
          <input id="deck-name" className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="deck-group">
            {t('deck.group')}
          </label>
          <input
            id="deck-group"
            className="field"
            value={group}
            list="deck-groups"
            placeholder={t('deck.groupPlaceholder')}
            onChange={(e) => setGroup(e.target.value)}
          />
          <datalist id="deck-groups">
            {groups?.map((g) => <option key={g} value={g} />)}
          </datalist>
          <p className="mt-1 text-sm text-muted">{t('deck.groupHint')}</p>
        </div>
      </form>
    </Dialog>
  );
}
