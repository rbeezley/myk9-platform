import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isApplePlatform,
  shortcutHint,
  shortcutKeyParts,
} from '@/components/common/shortcutKeyLabels';

const WINDOWS_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the launcher shortcut hint (MYK9-2755)', () => {
  it('reads "Ctrl K" off macOS and "⌘K" on macOS', () => {
    expect(shortcutHint('Meta+K', false)).toBe('Ctrl K');
    expect(shortcutHint('Meta+K', true)).toBe('⌘K');
  });

  it('names each key the way the keyboard does, for the shortcuts overlay too', () => {
    expect(shortcutKeyParts('Meta+K', false)).toEqual(['Ctrl', 'K']);
    expect(shortcutKeyParts('Meta+K', true)).toEqual(['⌘', 'K']);
    expect(shortcutKeyParts('Shift+Alt+p', false)).toEqual(['⇧', 'Alt', 'P']);
    expect(shortcutKeyParts('Shift+Alt+p', true)).toEqual(['⇧', '⌥', 'P']);
  });

  it('reads the platform from the browser: Windows is not Apple, a Mac is', () => {
    vi.stubGlobal('navigator', { userAgent: WINDOWS_CHROME, maxTouchPoints: 0 });
    expect(isApplePlatform()).toBe(false);
    expect(shortcutHint('Meta+K')).toBe('Ctrl K');

    vi.stubGlobal('navigator', { userAgent: MAC_SAFARI, maxTouchPoints: 0 });
    expect(isApplePlatform()).toBe(true);
    expect(shortcutHint('Meta+K')).toBe('⌘K');
  });
});
