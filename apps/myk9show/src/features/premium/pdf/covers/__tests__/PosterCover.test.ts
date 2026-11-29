import { describe, it, expect, vi } from 'vitest';

vi.mock('@react-pdf/renderer', () => ({
  View: () => null,
  Text: () => null,
  Page: () => null,
  Image: () => null,
  StyleSheet: { create: (s: unknown) => s },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
}));

// Import after mocks so @react-pdf side effects in the module graph are stubbed.
import { composeClosing } from '../PosterCover';

describe('composeClosing', () => {
  it('has nothing to show without a closing date', () => {
    expect(composeClosing(null, 'AKC')).toEqual({ date: null, detail: null });
  });

  it('prints the end-of-day entry window time for AKC, whatever the stored shape', () => {
    for (const stored of [
      '2026-05-15',
      '2026-05-15T00:00:00+00:00',
      '2026-05-15T00:00:00Z',
      '2026-05-15T17:00:00Z',
    ]) {
      expect(composeClosing(stored, 'AKC')).toEqual({ date: 'May 15, 2026', detail: '11:59 PM' });
    }
  });

  it('prints the date alone for other registries, never a time read from the stored value', () => {
    for (const org of ['UKC', 'ASCA']) {
      expect(composeClosing('2026-05-15T00:00:00+00:00', org)).toEqual({
        date: 'May 15, 2026',
        detail: null,
      });
    }
  });
});
