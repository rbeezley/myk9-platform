import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { toast } from 'sonner';
import { ON_DEMAND_CHUNK_UNAVAILABLE } from '@/swOnDemandChunks';
import { PAGE_SCOPED_TOAST_ID_PREFIX, survivesPageChange } from '@/components/layout/toastScope';
import {
  NOT_DOWNLOADED_YET_DESCRIPTION,
  NOT_DOWNLOADED_YET_TITLE,
  RESTART_THE_APP_LABEL,
} from '@/lib/offlineCopy';
import { installOnDemandChunkNotice } from './onDemandChunkNotice';

function fakeContainer() {
  let handler: ((event: MessageEvent) => void) | undefined;
  return {
    addEventListener: vi.fn((_type: string, fn: (event: MessageEvent) => void) => {
      handler = fn;
    }),
    removeEventListener: vi.fn(),
    send: (data: unknown) => handler?.({ data } as MessageEvent),
  };
}

describe('installOnDemandChunkNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the plain "not on this device yet" message when the worker reports a missing chunk', () => {
    const container = fakeContainer();
    installOnDemandChunkNotice(container as unknown as ServiceWorkerContainer);
    container.send({ type: ON_DEMAND_CHUNK_UNAVAILABLE, url: 'https://x/assets/scripts/es-a.js' });
    expect(toast.error).toHaveBeenCalledWith(NOT_DOWNLOADED_YET_TITLE, {
      id: `${PAGE_SCOPED_TOAST_ID_PREFIX}on-demand-chunk-unavailable`,
      description: NOT_DOWNLOADED_YET_DESCRIPTION,
      duration: Infinity,
      action: { label: RESTART_THE_APP_LABEL, onClick: expect.any(Function) },
    });
  });

  it('clears when the person leaves the screen, because the toast is page-scoped', () => {
    const container = fakeContainer();
    installOnDemandChunkNotice(container as unknown as ServiceWorkerContainer);
    container.send({ type: ON_DEMAND_CHUNK_UNAVAILABLE, url: 'https://x/assets/scripts/es-a.js' });
    const [, options] = vi.mocked(toast.error).mock.calls[0]!;
    expect(survivesPageChange({ id: options!.id!, duration: options!.duration })).toBe(false);
  });

  it('ignores every other service worker message', () => {
    const container = fakeContainer();
    installOnDemandChunkNotice(container as unknown as ServiceWorkerContainer);
    container.send({ type: 'something-else' });
    container.send('text');
    container.send(null);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('removes its listener when stopped, and does nothing without a service worker', () => {
    const container = fakeContainer();
    const stop = installOnDemandChunkNotice(container as unknown as ServiceWorkerContainer);
    stop();
    expect(container.removeEventListener).toHaveBeenCalledTimes(1);
    expect(() => installOnDemandChunkNotice(undefined)()).not.toThrow();
  });
});
