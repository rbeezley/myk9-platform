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
  it('has nothing to show without a closing moment', () => {
    expect(composeClosing(null)).toEqual({ date: null });
  });

  it('shows the premium facts text as it is, time and zone included', () => {
    expect(composeClosing('Friday, May 15, 2026, 5:00 PM Central')).toEqual({
      date: 'Friday, May 15, 2026, 5:00 PM Central',
    });
  });
});
