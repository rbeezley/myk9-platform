import { detectPlatform } from '@/lib/voice-utils';

/**
 * Whether the keyboard in front of the viewer has a Command key: a Mac, or an iPad or iPhone with a
 * keyboard. Read once per call from the user agent; false where there is no navigator.
 */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
  return platform === 'mac' || platform === 'ios';
}

/**
 * The keys of a modifier combo as the viewer's keyboard names them, one entry per key:
 * "Meta+K" is ⌘ K on a Mac and Ctrl K everywhere else (the shortcut accepts either key,
 * `useKeyboardShortcuts`). The one mapping for every place a shortcut is shown (MYK9-2755).
 */
export function shortcutKeyParts(keys: string, apple: boolean = isApplePlatform()): string[] {
  return keys.split('+').map(part => {
    if (part === 'Meta') return apple ? '⌘' : 'Ctrl';
    if (part === 'Ctrl') return 'Ctrl';
    if (part === 'Shift') return '⇧';
    if (part === 'Alt') return apple ? '⌥' : 'Alt';
    return part.toUpperCase();
  });
}

/** One-line hint for a combo: "⌘K" on a Mac, "Ctrl K" elsewhere. */
export function shortcutHint(keys: string, apple: boolean = isApplePlatform()): string {
  return shortcutKeyParts(keys, apple).join(apple ? '' : ' ');
}
