import { describe, expect, it } from 'vitest';
import { getClassShowDeskHref } from './paperScoresheetHelpers';

describe('getClassShowDeskHref (MYK9-2669)', () => {
  it('opens the class on Show Desk, on its trial day', () => {
    expect(
      getClassShowDeskHref({ showId: 'show-1', classId: 'class-1', trialDate: '2026-05-10' })
    ).toBe('/shows/show-1?day=2026-05-10&focus=class-1');
  });

  it('has no link until the show and class are known', () => {
    expect(getClassShowDeskHref({ classId: 'class-1' })).toBeNull();
    expect(getClassShowDeskHref({ showId: 'show-1' })).toBeNull();
  });
});
