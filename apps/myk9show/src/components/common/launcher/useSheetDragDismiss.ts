import { useRef, useState, type PointerEvent } from 'react';

/** How far down the handle must travel before letting go closes the sheet. */
const DISMISS_DISTANCE_PX = 80;

/**
 * The phone sheet's drag handle: the sheet follows the finger down, and a drag past
 * `DISMISS_DISTANCE_PX` closes it; anything shorter springs back. Upward drags do nothing.
 */
export function useSheetDragDismiss(onDismiss: () => void) {
  const startY = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);

  const finish = (event: PointerEvent<HTMLElement>, allowDismiss: boolean) => {
    if (startY.current === null) return;
    const distance = event.clientY - startY.current;
    startY.current = null;
    setOffset(0);
    if (allowDismiss && distance > DISMISS_DISTANCE_PX) onDismiss();
  };

  return {
    offset,
    handleProps: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        startY.current = event.clientY;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (startY.current === null) return;
        setOffset(Math.max(0, event.clientY - startY.current));
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => finish(event, true),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event, false),
    },
  };
}
