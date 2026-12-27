import { describe, expect, it } from 'vitest';
import { registrationToEntries } from './registrationToEntries';

describe('registrationToEntries', () => {
  const run = (handler: { handlerId: string; handlerName: string; isOwner: boolean }) =>
    registrationToEntries(
      'show-1',
      [{ dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] }],
      { 'dog-1|class-1': handler },
      [{ id: 'class-1', entryFee: 25 }]
    )[0]?.registrationData;

  it('never forwards the Owner placeholder as a handler name, and keeps the id', () => {
    const data = run({ handlerId: 'owner-1', handlerName: 'Owner', isOwner: true });
    expect(data?.handler).toBe('');
    expect(data?.handlerId).toBe('owner-1');
  });

  it('passes a typed real name through', () => {
    expect(run({ handlerId: 'owner-1', handlerName: ' Pat Real ', isOwner: true })?.handler).toBe(
      'Pat Real'
    );
  });

  it('preserves handler id and display name for on-behalf entries', () => {
    const entries = registrationToEntries(
      'show-1',
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
        },
      ],
      {
        'dog-1|class-1': {
          handlerId: 'handler-person-1',
          handlerName: 'Grace Hollis',
          isOwner: false,
        },
      },
      [{ id: 'class-1', entryFee: 25 }],
      { preEntryFee: '30', dayOfShowFee: '35', startDate: '2026-09-01' }
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]?.registrationData).toEqual(
      expect.objectContaining({
        handler: 'Grace Hollis',
        handlerId: 'handler-person-1',
      })
    );
  });

  it('marks only the classes staff chose to enter over the limit (MYK9-3666)', () => {
    const entries = registrationToEntries(
      'show-1',
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [
            { classId: 'class-1', fullClassChoice: 'enter' },
            { classId: 'class-2', fullClassChoice: 'waitlist' },
            { classId: 'class-3' },
          ],
        },
      ],
      {},
      []
    );
    expect(entries.map(entry => entry.overEntryLimit)).toEqual([true, undefined, undefined]);
  });
});
