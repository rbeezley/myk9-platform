import { describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted((): string[] => []);
vi.mock('./boot/installPromptCapture', () => ({
  startInstallPromptCapture: () => calls.push('listen for the install offer'),
}));
vi.mock('./main', () => ({ startApp: () => calls.push('start the app') }));

describe('start', () => {
  it('listens for the install offer before the app has loaded', async () => {
    await import('./start');

    // The browser makes the offer once, so this cannot wait for main.tsx to arrive.
    expect(calls).toEqual(['listen for the install offer']);
    await vi.waitFor(() =>
      expect(calls).toEqual(['listen for the install offer', 'start the app'])
    );
  });
});
