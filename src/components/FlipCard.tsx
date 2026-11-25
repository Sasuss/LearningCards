import { forwardRef, type ReactNode } from 'react';

/**
 * A two-sided card that turns over with a 3D flip when clicked (or Enter/Space while focused).
 * Interactive children (video controls, buttons) should stop click propagation so they don't flip it.
 */
export const FlipCard = forwardRef<
  HTMLDivElement,
  {
    flipped: boolean;
    onFlip: () => void;
    front: ReactNode;
    back: ReactNode;
    label: string;
    className?: string;
    faceClassName?: string;
    /** Plays a short "dealt onto the table" animation when the card mounts. */
    deal?: boolean;
  }
>(function FlipCard({ flipped, onFlip, front, back, label, className = '', faceClassName = '', deal }, ref) {
  return (
    <div className={`flip-scene ${deal ? 'flip-deal' : ''} ${className}`}>
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-pressed={flipped}
        onClick={onFlip}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onFlip();
          }
        }}
        className={`flip-inner ${flipped ? 'is-flipped' : ''}`}
      >
        <div className={`flip-face ${faceClassName}`} aria-hidden={flipped}>
          {front}
        </div>
        <div className={`flip-face flip-back ${faceClassName}`} aria-hidden={!flipped}>
          {back}
        </div>
      </div>
    </div>
  );
});

/** Wrap interactive content inside a FlipCard so clicks on it don't turn the card. */
export function NoFlip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={className} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}
