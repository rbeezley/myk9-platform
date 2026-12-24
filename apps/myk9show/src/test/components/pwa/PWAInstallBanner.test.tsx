import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PWAInstallBanner } from '@/components/pwa/PWAInstallBanner';
import type { UsePWAInstallReturn } from '@/hooks/usePWAInstall';

const { mockUsePWAInstall } = vi.hoisted(() => ({
  mockUsePWAInstall: vi.fn(),
}));

vi.mock('@/hooks/usePWAInstall', () => ({
  usePWAInstall: () => mockUsePWAInstall(),
}));

const HEIGHT_VAR = '--pwa-install-height';
const publishedHeight = () => document.documentElement.style.getPropertyValue(HEIGHT_VAR);

function makeReturn(overrides: Partial<UsePWAInstallReturn> = {}): UsePWAInstallReturn {
  return {
    isInstalled: false,
    wasInstalledBefore: false,
    canInstall: false,
    isDismissed: false,
    isIOSSafari: false,
    promptInstall: vi.fn().mockResolvedValue(false),
    dismissInstallPrompt: vi.fn(),
    getInstallInstructions: vi.fn().mockReturnValue(''),
    ...overrides,
  };
}

describe('PWAInstallBanner', () => {
  beforeEach(() => {
    mockUsePWAInstall.mockReset();
    document.documentElement.style.removeProperty(HEIGHT_VAR);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty(HEIGHT_VAR);
  });

  // The fixed AppHeader, sidebar and sticky bars start below the height the
  // banner publishes. It must be the measured height: the text wraps on narrow
  // phones and enlarged text, and a fixed number leaves the header underneath.
  it('publishes its measured height to <html> while showing', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(96);
    mockUsePWAInstall.mockReturnValue(makeReturn({ isIOSSafari: true }));

    render(<PWAInstallBanner />);

    expect(screen.getByText('Install myK9Show')).toBeInTheDocument();
    expect(publishedHeight()).toBe('96px');
  });

  // Rotating the phone or enlarging text re-wraps the banner after it mounts.
  it('publishes the new height when the banner is resized', () => {
    let resize = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      }
    );
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(78);
    mockUsePWAInstall.mockReturnValue(makeReturn({ canInstall: true }));
    render(<PWAInstallBanner />);

    height.mockReturnValue(126);
    resize();

    expect(publishedHeight()).toBe('126px');
  });

  it('gives the space back when dismissed while still mounted', () => {
    mockUsePWAInstall.mockReturnValue(makeReturn({ canInstall: true }));
    const { rerender } = render(<PWAInstallBanner />);
    expect(publishedHeight()).not.toBe('');

    mockUsePWAInstall.mockReturnValue(makeReturn({ canInstall: true, isDismissed: true }));
    rerender(<PWAInstallBanner />);

    expect(publishedHeight()).toBe('');
  });

  it('takes no space when the app is already installed', () => {
    mockUsePWAInstall.mockReturnValue(makeReturn({ isInstalled: true, isIOSSafari: true }));

    render(<PWAInstallBanner />);

    expect(screen.queryByText('Install myK9Show')).not.toBeInTheDocument();
    expect(publishedHeight()).toBe('');
  });

  it('takes no space when the prompt was dismissed', () => {
    mockUsePWAInstall.mockReturnValue(makeReturn({ canInstall: true, isDismissed: true }));

    render(<PWAInstallBanner />);

    expect(screen.queryByText('Install myK9Show')).not.toBeInTheDocument();
    expect(publishedHeight()).toBe('');
  });

  it('gives the space back on unmount so the header returns to the top', () => {
    mockUsePWAInstall.mockReturnValue(makeReturn({ canInstall: true }));

    const { unmount } = render(<PWAInstallBanner />);
    expect(publishedHeight()).not.toBe('');

    unmount();
    expect(publishedHeight()).toBe('');
  });
});
