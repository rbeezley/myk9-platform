import { describe, expect, it } from 'vitest';

import type { OpenSpotInClass } from '@/features/waiting-for-you/waitlistWaiting';
import { answerableSpots } from '../waitlistSpotAnswerable';
import { waitlistSpotKey } from '../waitlistSpotDismissalStore';

function spot(classId: string, nextEntryId: string | null): OpenSpotInClass {
  return {
    classId,
    className: `Class ${classId}`,
    trialId: null,
    nextDogName: nextEntryId ? 'Juni' : null,
    nextEntryId,
    nextJoinedVia: nextEntryId ? 'online' : null,
  };
}

// The rule both the folded Needs attention line and the waitlist card read (MYK9-2968).
describe('answerableSpots', () => {
  it('has nothing to answer before the waitlist is read', () => {
    expect(answerableSpots(null, new Set())).toEqual([]);
  });

  it('drops a spot with no dog in line and a spot put away with Not now', () => {
    const waitlist = {
      count: 0,
      runOut: [],
      openSpots: [spot('a', null), spot('b', 'e-1'), spot('c', 'e-2')],
    };
    const dismissed = new Set([waitlistSpotKey('c', 'e-2')]);
    expect(answerableSpots(waitlist, dismissed).map(s => s.classId)).toEqual(['b']);
  });
});
