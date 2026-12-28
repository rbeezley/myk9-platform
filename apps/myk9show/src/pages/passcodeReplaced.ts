/**
 * MYK9-3703: a helper whose show code was replaced is sent back to code entry.
 * The toast is gone in seconds, so this flag keeps the explanation on screen
 * until they join with a code again or choose account sign-in.
 */
const KEY = 'myk9:passcode-replaced';

export function markPasscodeReplaced(): void {
  try {
    window.sessionStorage.setItem(KEY, '1');
  } catch {
    // Storage blocked: the toast still says what happened.
  }
}

export function readPasscodeReplaced(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPasscodeReplaced(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
