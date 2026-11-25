import { useEffect, useRef, useState } from 'react';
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
}: {
  mediaId: string;
  kind: MediaKind;
  prefs: MediaPrefs;
  onRateChange?: (rate: number) => void;
  onMutedChange?: (muted: boolean) => void;
  className?: string;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const media = useMediaUrl(mediaId);
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(prefs.playbackRate);
  const [muted, setMuted] = useState(prefs.muted);
  const [failed, setFailed] = useState(false);

  useEffect(() => setRate(prefs.playbackRate), [prefs.playbackRate]);
  useEffect(() => setMuted(prefs.muted), [prefs.muted]);
  useEffect(() => setFailed(false), [mediaId]);

  // playbackRate resets whenever a new source loads, so re-apply it.
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, media?.url]);

  if (media === undefined) {
    return <div className={`aspect-video w-full animate-pulse rounded-card bg-sunken ${className}`} />;
  }
  if (media === null || failed) {
    return (
      <div className={`flex aspect-video w-full items-center justify-center rounded-card bg-sunken p-4 text-center text-muted ${className}`}>
        {media === null ? t('media.missing') : t('media.cannotPlay')}
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <img
        src={media.url}
        alt=""
        className={`mx-auto max-h-[55dvh] w-auto max-w-full rounded-card object-contain ${className}`}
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
    ref,
    src: media.url,
    autoPlay: prefs.autoplay,
    loop: prefs.loop,
    muted,
    playsInline: true,
    preload: 'auto' as const,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onError: () => setFailed(true),
    onLoadedMetadata: () => {
      if (ref.current) ref.current.playbackRate = rate;
    },
  };

  return (
    <div className={`w-full ${className}`}>
      {kind === 'video' ? (
        <video
          {...common}
          onClick={togglePlay}
          className={`mx-auto block w-full cursor-pointer rounded-card bg-black object-contain ${compact ? 'max-h-[40dvh]' : 'max-h-[55dvh]'}`}
        />
      ) : (
        <div className="flex aspect-[3/1] w-full items-center justify-center rounded-card bg-sunken text-pine">
          <Music size={48} strokeWidth={2.2} />
          <audio {...common} />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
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
    </div>
  );
}
