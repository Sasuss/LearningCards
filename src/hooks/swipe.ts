import { useCallback, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from 'react';

/** How far (px) a card has to be dragged sideways to count as an answer. */
export const SWIPE_THRESHOLD = 90;

/**
 * Sideways drag of a card (finger or mouse). The card follows the pointer; letting go past the threshold calls
 * `onSwipe(right)`, otherwise it springs back. Vertical movement is left to page scrolling, and the click that
 * ends a drag is swallowed so it doesn't flip the card.
 */
export function useSwipe(onSwipe: (right: boolean) => void, enabled: boolean) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const offset = useRef(0);
  const dragged = useRef(false);
  const callback = useRef(onSwipe);
  useLayoutEffect(() => {
    callback.current = onSwipe;
  });

  const reset = useCallback(() => {
    start.current = null;
    offset.current = 0;
    setDx(0);
    setDragging(false);
  }, []);

  const end = (commit: boolean) => {
    start.current = null;
    if (!dragged.current) return;
    setDragging(false);
    if (commit && Math.abs(offset.current) >= SWIPE_THRESHOLD) {
      callback.current(offset.current > 0);
    } else {
      offset.current = 0;
      setDx(0);
    }
  };

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      dragged.current = false;
      if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if ((e.target as HTMLElement).closest('button, a, input, [data-no-swipe]')) return;
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const x = e.clientX - s.x;
      if (!dragged.current) {
        if (Math.abs(x) < 8) return;
        if (Math.abs(e.clientY - s.y) > Math.abs(x)) {
          start.current = null; // scrolling, not swiping
          return;
        }
        dragged.current = true;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId); // keep getting moves when the pointer leaves the card
        } catch {
          // The pointer is already gone (a very quick flick); the drag still works without capture.
        }
      }
      offset.current = x;
      setDx(x);
    },
    onPointerUp() {
      end(true);
    },
    onPointerCancel() {
      end(false);
    },
    onClickCapture(e: MouseEvent) {
      if (!dragged.current) return;
      dragged.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onDragStart(e: DragEvent) {
      e.preventDefault(); // images would otherwise start a native drag
    },
  };

  return { dx, dragging, reset, handlers };
}
