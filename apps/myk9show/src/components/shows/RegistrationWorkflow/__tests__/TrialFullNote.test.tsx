import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import type { ClassAvailability } from '@/hooks/useClassAvailability';
import type { ElementGroup, LevelInfo } from '../ClassSelectionStep.types';
import { TrialFullNote } from '../TrialFullNote';

const TRIAL = { id: 't1', name: 'Saturday Trial 1', maxTotalEntries: 60 };
const classes = [
  { trialId: 't1', currentEntries: 40 },
  { trialId: 't1', currentEntries: 20 },
  { trialId: 't2', currentEntries: 7 },
] as ClassAvailability[];

const groupsOf = (...levels: Partial<LevelInfo>[]) =>
  [{ levels: levels.map(level => ({ isTrialFull: true, ...level })) }] as ElementGroup[];

function note(groups: ElementGroup[], props: { forStaff?: boolean; contact?: string } = {}) {
  render(
    <TrialFullNote
      trial={TRIAL}
      groups={groups}
      classes={classes}
      forStaff={props.forStaff ?? false}
      secretaryContact={props.contact}
    />
  );
  return screen.queryByTestId('trial-full-note')?.textContent ?? null;
}

describe('TrialFullNote (MYK9-3672)', () => {
  it('says nothing while the trial has room', () => {
    expect(note(groupsOf({ isTrialFull: false }))).toBeNull();
  });

  it('tells an exhibitor which trial is full and that they can join the waitlist', () => {
    expect(note(groupsOf({ allowsWaitlist: true }, { allowsWaitlist: true }))).toBe(
      'Saturday Trial 1 is full. You can join the waitlist.'
    );
  });

  it('says only some classes have a waitlist', () => {
    expect(note(groupsOf({ allowsWaitlist: true }, { allowsWaitlist: false }))).toBe(
      'Saturday Trial 1 is full. Some of its classes have a waitlist you can join.'
    );
  });

  it('does not promise a waitlist on a class this dog cannot join', () => {
    const groups = groupsOf(
      { allowsWaitlist: true, isClassClosed: true },
      { allowsWaitlist: true, isCancelled: true },
      { allowsWaitlist: true, isAlreadyEntered: true },
      { allowsWaitlist: false }
    );
    expect(note(groups)).toBe('Saturday Trial 1 is full. Contact the show secretary.');
  });

  it('does not invite an exhibitor to a waitlist the dog is already on (MYK9-3889)', () => {
    const waitlistPlace = { status: 'waiting' as const, position: 2 };
    const groups = groupsOf({ allowsWaitlist: true, waitlistPlace }, { allowsWaitlist: false });
    expect(note(groups)).toBe('Saturday Trial 1 is full. Contact the show secretary.');
  });

  it('gives the secretary contact when there is no waitlist', () => {
    expect(note(groupsOf({ allowsWaitlist: false }), { contact: 'sec@example.com' })).toBe(
      'Saturday Trial 1 is full. Contact the show secretary at sec@example.com.'
    );
  });

  it('shows staff the count and their choices', () => {
    expect(note(groupsOf({ allowsWaitlist: true }), { forStaff: true })).toBe(
      'Saturday Trial 1 is full (60 of 60 entries). Select a class to join the waitlist or enter this dog anyway.'
    );
  });

  it('does not claim a server count when it was counted on the device', () => {
    expect(note(groupsOf({ isCountedOnDevice: true }), { forStaff: true })).toBe(
      'Saturday Trial 1 looks full on this device. Selecting a class enters this dog over the limit.'
    );
  });
});
