import { describe, expect, it } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import { groupEntriesByShow, type MyShowDog } from './groupEntriesByShow';
import { buildDogLine, dogLineClassNotes, type MyShowDogLine } from './dogLineWords';

/** The line's classes as one comma list, as the dog line reads them. */
function dogLineClassText(line: Pick<MyShowDogLine, 'classes'>): string {
  return line.classes
    .map(cls => {
      const notes = dogLineClassNotes(cls);
      return notes ? `${cls.name} (${notes})` : cls.name;
    })
    .join(', ');
}
import type { EntryClass } from './my-entries-types';

function dogWith(classes: EntryClass[], entryStatus = EntryStatus.ACCEPTED): MyShowDog {
  const [group] = groupEntriesByShow(
    toOrders([makeRow({ dogName: 'Juni', entryStatus, classes })])
  );
  const dog = group?.dogs[0];
  if (!dog) throw new Error('fixture produced no dog');
  return dog;
}

describe('buildDogLine', () => {
  it('reads a finished show the way its card did: an unresolved entry is "Review incomplete"', () => {
    const dog = dogWith(
      [
        makeClass({
          id: 'a',
          classId: 'ca',
          name: 'Container Novice A',
          entryStatus: EntryStatus.PENDING,
        }),
      ],
      EntryStatus.PENDING
    );
    const past = buildDogLine(dog, false, true);
    expect(past.status).toBe('Review incomplete');
    // The dog's word says it once; the class does not repeat "pending review" beside it.
    expect(dogLineClassText(past)).toBe('Container Novice A');
    expect(buildDogLine(dog, false).status).not.toBe('Review incomplete');
  });

  it('lists the classes once, with no per-class word when they all agree', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({ id: 'a', classId: 'ca', name: 'Container Novice A' }),
        makeClass({ id: 'b', classId: 'cb', name: 'Interior Novice A' }),
      ]),
      false
    );
    expect(line.dogName).toBe('Juni');
    expect(dogLineClassText(line)).toBe('Container Novice A, Interior Novice A');
    expect(line.status).toBe('Accepted');
  });

  it('marks an expired wait-list offer beside a class still pending (MYK9-3801)', () => {
    const line = buildDogLine(
      dogWith(
        [
          makeClass({
            id: 'a',
            classId: 'ca',
            name: 'Buried Novice A',
            entryStatus: EntryStatus.PENDING,
            entryStatusKind: 'not_accepted',
            isLapsedOffer: true,
          }),
          makeClass({
            id: 'b',
            classId: 'cb',
            name: 'Exterior Novice A',
            entryStatus: EntryStatus.PENDING,
            entryStatusKind: 'pending',
          }),
        ],
        EntryStatus.PENDING
      ),
      false
    );
    expect(dogLineClassText(line)).toBe(
      'Buried Novice A (offer expired), Exterior Novice A (pending review)'
    );
  });

  it('names the class that differs, in the words the class rows use', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({ id: 'a', classId: 'ca', name: 'Container Advanced' }),
        makeClass({
          id: 'b',
          classId: 'cb',
          name: 'Interior Advanced',
          entryStatus: EntryStatus.PENDING,
        }),
        makeClass({
          id: 'c',
          classId: 'cc',
          name: 'Exterior Advanced',
          entryStatus: EntryStatus.CANCELLED,
        }),
      ]),
      false
    );
    expect(dogLineClassText(line)).toBe(
      'Container Advanced, Interior Advanced (pending review), Exterior Advanced (withdrawn)'
    );
  });

  it('says one word for the dog when every class is pending review', () => {
    const line = buildDogLine(
      dogWith(
        [
          makeClass({
            id: 'a',
            classId: 'ca',
            name: 'Container Novice A',
            entryStatus: EntryStatus.PENDING,
          }),
          makeClass({
            id: 'b',
            classId: 'cb',
            name: 'Buried Novice A',
            entryStatus: EntryStatus.PENDING,
          }),
        ],
        EntryStatus.PENDING
      ),
      false
    );
    expect(dogLineClassText(line)).toBe('Container Novice A, Buried Novice A');
    expect(line.status).toBe('Pending review');
  });

  it('says Cancelled for a cancelled show', () => {
    expect(buildDogLine(dogWith([makeClass()]), true).status).toBe('Cancelled');
  });

  it('says which class needs payment and which has a change waiting', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({ id: 'a', classId: 'ca', name: 'Container Advanced' }),
        makeClass({
          id: 'b',
          classId: 'cb',
          name: 'Interior Advanced',
          entryStatus: EntryStatus.WAITLIST,
          isOpenWaitlistOffer: true,
        }),
        makeClass({
          id: 'c',
          classId: 'cc',
          name: 'Exterior Advanced',
          entryStatus: EntryStatus.MOVE_UP_REQUESTED,
        }),
      ]),
      false
    );
    expect(dogLineClassText(line)).toBe(
      'Container Advanced, Interior Advanced (payment needed), Exterior Advanced (change requested)'
    );
  });

  it('keeps one shared word when the dog status says something else', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({
          id: 'a',
          classId: 'ca',
          name: 'Container Novice A',
          entryStatus: EntryStatus.MOVE_UP_REQUESTED,
        }),
      ]),
      false
    );
    expect(dogLineClassText(line)).toContain('(change requested)');
  });

  it('tells the same class in two trials apart by day and trial', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({
          id: 'a',
          classId: 'ca',
          name: 'Container Novice A',
          trialNumber: 'Trial 1',
          trialName: 'Trial 1',
        }),
        makeClass({
          id: 'b',
          classId: 'cb',
          name: 'Container Novice A',
          trialNumber: 'Trial 2',
          trialName: 'Trial 2',
          entryStatus: EntryStatus.CANCELLED,
        }),
      ]),
      false
    );
    const [first, second] = line.classes;
    expect(first?.when).toMatch(/Trial 1/);
    expect(second?.when).toMatch(/Trial 2/);
    expect(second?.word).toBe('withdrawn');
  });

  it('keeps a declined class change visible after the entry returns to accepted', () => {
    const line = buildDogLine(
      dogWith([
        makeClass({ id: 'a', classId: 'ca', name: 'Container Advanced' }),
        makeClass({
          id: 'b',
          classId: 'cb',
          name: 'Interior Advanced',
          specialRequests: 'Move-up denied: The class is full',
        }),
      ]),
      false
    );
    expect(dogLineClassText(line)).toBe(
      'Container Advanced, Interior Advanced (class change declined)'
    );
  });
});
