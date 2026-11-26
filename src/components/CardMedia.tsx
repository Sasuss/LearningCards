import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Music, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { MediaKind } from '../db/schema';
import { useMediaUrl } from '../hooks/media';
import { ICON } from './ui';

export const SPEEDS = [0.5, 0.75, 1] as const;

export interface MediaPrefs {
  autoplay: boolean;
  loop: boolean;
  muted: boolean;
  playbackRate: number;
}

export function CardMedia({
  mediaId,
  kind,
  prefs,
  onRateChange,
  onMutedChange,
  className = '',
  compact,
  fill,
  bare,
  active = true,
  videoClickPauses = true,
}: {
  mediaId: string;
  kind: MediaKind;
  prefs: MediaPrefs;
  onRateChange?: (rate: number) => void;
  onMutedChange?: (muted: boolean) => void;
  className?: string;
  compact?: boolean;
  /** Fill the parent's height (the parent must have a definite height). */
  fill?: boolean;
  /** No control bar (used in small previews). */
  bare?: boolean;
  /** When false the media is paused; when it becomes true it restarts (if autoplay is on). */
  active?: boolean;
  /** Clicking the video toggles play/pause. Off inside flip cards, where a click turns the card. */
  videoClickPauses?: boolean;
}) {
  const { t } = useTranslation();
  const media = useMediaUrl(mediaId);
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(prefs.playbackRate);
  const [muted, setMuted] = useState(prefs.muted);
  const [failed, setFailed] = useState(false);
  // When the element goes away, drop its source so the browser frees the decoder right away
  // (cards come and go quickly while studying).
  const attach = useCallback((el: (HTMLVideoElement & HTMLAudioElement) | null) => {
    ref.current = el;
    if (!el) return;
    return () => {
      ref.current = null;
      // React may detach and re-attach the same element (Strict Mode); only release it once it's really gone.
      setTimeout(() => {
        if (el.isConnected) return;
        el.pause();
        el.removeAttribute('src');
        el.load();
      });
    };
  }, []);

  useEffect(() => setRate(prefs.playbackRate), [prefs.playbackRate]);
  useEffect(() => setMuted(prefs.muted), [prefs.muted]);
  useEffect(() => setFailed(false), [mediaId]);

  // playbackRate resets whenever a new source loads, so re-apply it.
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, media?.url]);

  // Pause while hidden (e.g. on the other side of a flip card); restart when shown again.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!active) el.pause();
    else if (prefs.autoplay) {
      el.currentTime = 0;
      void el.play().catch(() => undefined);
    }
  }, [active, prefs.autoplay, media?.url]);

  const box = fill ? 'h-full' : 'aspect-video';
  if (media === undefined) {
    return <div className={`${box} w-full animate-pulse rounded-card bg-sunken ${className}`} />;
  }
  if (media === null || failed) {
    return (
      <div className={`flex ${box} w-full items-center justify-center rounded-card bg-sunken p-4 text-center text-muted ${className}`}>
        {media === null ? t('media.missing') : t('media.cannotPlay')}
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <img
        src={media.url}
        alt=""
        className={`mx-auto w-auto max-w-full rounded-card object-contain ${fill ? 'h-full min-h-0' : 'max-h-[55dvh]'} ${className}`}
      />
    );
  }

  const togglePlay = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };
  const replay = () => {
    const el = ref.current;
    if (!el) return;
    el.currentTime = 0;
    void el.play().catch(() => undefined);
  };
  const changeRate = (r: number) => {
    setRate(r);
    onRateChange?.(r);
  };
  const toggleMute = () => {
    setMuted(!muted);
    onMutedChange?.(!muted);
  };

  const common = {
    ref: attach,
    src: media.url,
    autoPlay: prefs.autoplay && active,
    loop: prefs.loop,
    // Silent video previews; bare audio keeps sound (it only plays after a click).
    muted: bare && kind === 'video' ? true : muted,
    playsInline: true,
    preload: 'auto' as const,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onError: () => setFailed(true),
    onLoadedMetadata: () => {
      if (ref.current) ref.current.playbackRate = rate;
    },
  };

  const videoSize = fill ? 'min-h-0 flex-1' : compact ? 'max-h-[40dvh]' : 'max-h-[55dvh]';

  return (
    <div className={`w-full ${fill ? 'flex h-full min-h-0 flex-col' : ''} ${className}`}>
      {kind === 'video' ? (
        <video
          {...common}
          onClick={bare || !videoClickPauses ? undefined : togglePlay}
          className={`mx-auto block w-full rounded-card bg-black object-contain ${!bare && videoClickPauses ? 'cursor-pointer' : ''} ${videoSize}`}
        />
      ) : (
        <div className={`flex w-full items-center justify-center rounded-card bg-sunken text-pine ${fill ? 'min-h-0 flex-1' : 'aspect-[3/1]'}`}>
          <Music size={48} strokeWidth={2.2} />
          <audio {...common} />
        </div>
      )}
      {!bare && (
        // Clicks on the controls must not reach a surrounding flip card.
        <div className="mt-2 flex shrink-0 flex-wrap items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn-ghost btn-sm px-2" onClick={togglePlay} aria-label={playing ? t('media.pause') : t('media.play')}>
            {playing ? <Pause {...ICON} /> : <Play {...ICON} />}
          </button>
          <button type="button" className="btn-ghost btn-sm px-2" onClick={replay} aria-label={t('media.replay')}>
            <RotateCcw {...ICON} />
          </button>
          <div className="mx-1 inline-flex rounded-md border border-line bg-sunken p-0.5" role="group" aria-label={t('media.speed')}>
            {SPEEDS.map((s) => (
              <button
                type="button"
                key={s}
                onClick={() => changeRate(s)}
                aria-pressed={rate === s}
                className={`rounded-[5px] px-2 py-1 text-sm font-semibold tabular-nums ${
                  rate === s ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
          <button type="button" className="btn-ghost btn-sm px-2" onClick={toggleMute} aria-label={muted ? t('media.unmute') : t('media.mute')}>
            {muted ? <VolumeX {...ICON} /> : <Volume2 {...ICON} />}
          </button>
        </div>
      )}
    </div>
  );
}
