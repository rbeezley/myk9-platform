import { describe, expect, it } from 'vitest';
import { getClassBackHref } from './paperScoresheetHelpers';

describe('getClassBackHref (MYK9-2669)', () => {
  it('opens the class on Show Desk, on its trial day, for a show manager', () => {
    expect(
      getClassBackHref({
        showId: 'show-1',
        classId: 'class-1',
        trialDate: '2026-05-10',
        canManageShow: true,
      })
    ).toBe('/shows/show-1?day=2026-05-10&focus=class-1');
  });

  it('keeps the class page for a scorer who cannot manage the show', () => {
    expect(getClassBackHref({ showId: 'show-1', classId: 'class-1', canManageShow: false })).toBe(
      '/classes/class-1'
    );
  });

  it('gives a scorer who cannot manage the show the resolved class-detail URL', () => {
    expect(
      getClassBackHref({
        showId: 'show-1',
        trialId: 'trial-1',
        classId: 'class-1',
        canManageShow: false,
      })
    ).toBe('/shows/show-1/trials/trial-1/classes/class-1');
  });

  it('keeps the class page while the show is not resolved', () => {
    expect(getClassBackHref({ classId: 'class-1', canManageShow: true })).toBe('/classes/class-1');
  });

  it('has no link without a class', () => {
    expect(getClassBackHref({ showId: 'show-1', canManageShow: true })).toBeNull();
  });
});
