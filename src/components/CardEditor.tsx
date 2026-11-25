import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2 } from 'lucide-react';
import { db, type Card } from '../db/schema';
import { addCard, deleteCard, moveCard, replaceCardMedia, updateCard } from '../db/repo';
import { useSettings } from '../db/settings';
import { mediaKindOf } from '../import/media';
import { CardMedia } from './CardMedia';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog, ICON, Toggle } from './ui';

const ACCEPT = 'video/*,audio/*,image/*,.mov,.m4v,.mkv';

/** Edit an existing card, or create one when `card` is null. */
export function CardEditor({
  open,
  onClose,
  card,
  deckId,
}: {
  open: boolean;
  onClose: () => void;
  card: Card | null;
  deckId: string;
}) {
  const { t } = useTranslation();
  const settings = useSettings();
  const decks = useLiveQuery(() => db.decks.orderBy('name').toArray(), []);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [notes, setNotes] = useState('');
  const [targetDeck, setTargetDeck] = useState(deckId);
  const [suspended, setSuspended] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [removeMedia, setRemoveMedia] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFront(card?.front ?? '');
    setBack(card?.back ?? '');
    setNotes(card?.notes ?? '');
    setTargetDeck(card?.deckId ?? deckId);
    setSuspended(!!card?.suspended);
    setFile(null);
    setRemoveMedia(false);
    setError('');
  }, [open, card, deckId]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!front.trim()) return;
    if (file && !mediaKindOf(file.name, file.type)) {
      setError(t('card.unsupported'));
      return;
    }
    setSaving(true);
    try {
      if (!card) {
        await addCard({ deckId: targetDeck, front, back, notes, file });
      } else {
        await updateCard(card.id, { front, back, notes, suspended: suspended ? 1 : 0 });
        if (file) await replaceCardMedia(card.id, file);
        else if (removeMedia) await replaceCardMedia(card.id, null);
        if (targetDeck !== card.deckId) await moveCard(card.id, targetDeck);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const showMedia = card?.mediaId && card.mediaKind && !file && !removeMedia;

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        wide
        title={card ? t('card.edit') : t('card.add')}
        footer={
          <>
            {card && (
              <button type="button" className="btn-danger mr-auto" onClick={() => setConfirmDelete(true)}>
                <Trash2 {...ICON} />
                {t('common.delete')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" form="card-form" className="btn-primary" disabled={!front.trim() || saving}>
              {t('common.save')}
            </button>
          </>
        }
      >
        <form id="card-form" onSubmit={save} className="space-y-4">
          <div>
            <label className="label" htmlFor="card-front">
              {t('card.front')}
            </label>
            <input id="card-front" className="field" value={front} onChange={(e) => setFront(e.target.value)} autoFocus={!card} />
          </div>

          <div>
            <span className="label">{t('card.media')}</span>
            {showMedia && (
              <CardMedia mediaId={card.mediaId!} kind={card.mediaKind!} prefs={{ ...settings, autoplay: false }} compact className="mb-2" />
            )}
            {file && <p className="mb-2 text-sm font-semibold">{file.name}</p>}
            <div className="flex flex-wrap gap-2">
              <label className="btn-secondary btn-sm cursor-pointer">
                {card?.mediaId || file ? t('card.replaceFile') : t('card.chooseFile')}
                <input
                  type="file"
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setRemoveMedia(false);
                  }}
                />
              </label>
              {(showMedia || file) && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    setFile(null);
                    setRemoveMedia(!!card?.mediaId);
                  }}
                >
                  {t('card.removeFile')}
                </button>
              )}
            </div>
            {error && <p className="mt-1 text-sm text-danger">{error}</p>}
          </div>

          <div>
            <label className="label" htmlFor="card-back">
              {t('card.back')}
            </label>
            <textarea id="card-back" className="field min-h-16" value={back} onChange={(e) => setBack(e.target.value)} />
            <p className="mt-1 text-sm text-muted">{t('card.backHint')}</p>
          </div>

          <div>
            <label className="label" htmlFor="card-notes">
              {t('card.notes')}
            </label>
            <textarea id="card-notes" className="field min-h-16" value={notes} placeholder={t('card.notesPlaceholder')} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div>
            <label className="label" htmlFor="card-deck">
              {t('card.deck')}
            </label>
            <select id="card-deck" className="field" value={targetDeck} onChange={(e) => setTargetDeck(e.target.value)}>
              {decks?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.group ? `${d.group} / ${d.name}` : d.name}
                </option>
              ))}
            </select>
          </div>

          {card && <Toggle checked={suspended} onChange={setSuspended} label={t('card.suspend')} hint={t('card.suspendHint')} />}
        </form>
      </Dialog>

      {card && (
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={t('card.deleteTitle')}
          confirmLabel={t('common.delete')}
          danger
          onConfirm={async () => {
            await deleteCard(card.id);
            onClose();
          }}
        >
          {t('card.deleteText', { name: card.front })}
        </ConfirmDialog>
      )}
    </>
  );
}
