/**
 * The dialog opens under the finger that just tapped Save, so the second half of
 * a double tap can land on Confirm & Submit before the judge has read anything
 * (MYK9-3617). A press is that second half only when it is BOTH soon after the
 * dialog opened and on the spot of the press before it. A press elsewhere or
 * later, and a keyboard press (no position), go through.
 */
import { useState, type MouseEvent } from 'react';

const REPEAT_WINDOW_MS = 600;
const REPEAT_RADIUS_PX = 64;

let lastPress: { x: number; y: number } | null = null;

// Capture phase, installed when a scoresheet loads, so Save's press is on record
// before the dialog exists.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    event => {
      lastPress = { x: event.clientX, y: event.clientY };
    },
    { capture: true, passive: true }
  );
}

export function useRepeatTapGuard(onPress: () => void) {
  // The press that opened the dialog, held before any press inside it.
  const [opened] = useState(() => ({ at: performance.now(), press: lastPress }));

  return (event: MouseEvent) => {
    const { at, press } = opened;
    // A tap has a position; a keyboard press reports 0,0.
    const tapped = event.clientX !== 0 || event.clientY !== 0;
    const repeat =
      tapped &&
      press !== null &&
      performance.now() - at < REPEAT_WINDOW_MS &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) < REPEAT_RADIUS_PX;
    if (!repeat) onPress();
  };
}
