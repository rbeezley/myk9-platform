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
    expect(composeClosing(null)).toEqual({ date: null });
  });

  it('prints the date alone, whatever the stored shape', () => {
    for (const stored of [
      '2026-05-15',
      '2026-05-15T00:00:00+00:00',
      '2026-05-15T00:00:00Z',
      '2026-05-15T17:00:00Z',
    ]) {
      expect(composeClosing(stored)).toEqual({ date: 'May 15, 2026' });
    }
  });
});
