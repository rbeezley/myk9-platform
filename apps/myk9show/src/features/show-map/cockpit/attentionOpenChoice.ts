/**
 * Needs attention starts folded (owner, MYK9-2968), and the secretary's open or closed choice
 * lasts for the browser session: it survives a reload or a trip to another tab and back, and a new
 * session starts folded again. Storage that throws (private mode, quota) just means no memory.
 */
const OPEN_CHOICE_KEY = 'myk9:show-desk:attention-open';

export function readAttentionOpenChoice(): boolean | null {
  try {
    const stored = window.sessionStorage.getItem(OPEN_CHOICE_KEY);
    return stored === null ? null : stored === 'true';
  } catch {
    return null;
  }
}

export function writeAttentionOpenChoice(open: boolean): void {
  try {
    window.sessionStorage.setItem(OPEN_CHOICE_KEY, String(open));
  } catch {
    // No memory for this session; the strip still opens and closes.
  }
}
