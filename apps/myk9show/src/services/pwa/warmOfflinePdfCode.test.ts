import { describe, it, expect, vi } from 'vitest';
import { ON_DEMAND_WARM_REQUEST } from '@/swOnDemandChunks';
import { UserRole } from '@/types/auth-types';
import { hasPrintRole, requestPdfCodeWarmUp } from './warmOfflinePdfCode';

const container = (active: { postMessage: (m: unknown) => void } | null) => ({
  ready: Promise.resolve({ active }),
});

describe('hasPrintRole', () => {
  it('is true for secretaries, judges and site admins', () => {
    expect(hasPrintRole([UserRole.SECRETARY])).toBe(true);
    expect(hasPrintRole([UserRole.EXHIBITOR, UserRole.JUDGE])).toBe(true);
    expect(hasPrintRole([UserRole.SITE_ADMIN])).toBe(true);
  });

  it('is false for exhibitors and for no roles, so their phones skip the download', () => {
    expect(hasPrintRole([UserRole.EXHIBITOR])).toBe(false);
    expect(hasPrintRole([])).toBe(false);
  });
});

describe('requestPdfCodeWarmUp', () => {
  it('asks the active worker to download the PDF code', async () => {
    const postMessage = vi.fn();
    await expect(requestPdfCodeWarmUp(container({ postMessage }), true, false)).resolves.toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: ON_DEMAND_WARM_REQUEST });
  });

  it('does nothing offline, with data saver on, or without a worker', async () => {
    const postMessage = vi.fn();
    await expect(requestPdfCodeWarmUp(container({ postMessage }), false, false)).resolves.toBe(
      false
    );
    await expect(requestPdfCodeWarmUp(container({ postMessage }), true, true)).resolves.toBe(false);
    await expect(requestPdfCodeWarmUp(container(null), true, false)).resolves.toBe(false);
    await expect(requestPdfCodeWarmUp(undefined, true, false)).resolves.toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
});
