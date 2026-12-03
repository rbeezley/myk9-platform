import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { HandlerClashLanding } from '../HandlerClashLandingList';
import { buildHandlerClashLanding } from '../handlerClashLanding';
import {
  buildShowRegistrationPage,
  groupEntriesByShowRegistration,
} from '../showRegistrationProjection';

function entry(
  id: string,
  dogName: string,
  registrationId: string,
  handlerName: string,
  classId = 'class-1'
): EntryManagementEntry {
  return {
    id,
    registrationId,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName,
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName,
    classes: [
      {
        id,
        classId,
        name: classId === 'class-1' ? 'Container Novice A' : 'Interior Novice B',
        number: classId === 'class-1' ? 'CN-A' : 'IN-B',
        fee: 25,
        status: 'entered',
      },
    ],
    totalFee: 25,
    paidAmount: 0,
    entryStatus: EntryStatus.ACCEPTED,
    rawEntryStatus: 'accepted',
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-07-12T13:42:00Z'),
    lastUpdated: new Date('2026-07-12T13:42:00Z'),
  };
}

// Pair one: Poppy and Bean (form A and form B) share Alice in class 1. Pair two: Rex and Fig
// (form C) share Sam in class 2. Scout is on Poppy's form, with her own handler, unnamed.
function show(handlers: { bean?: string } = {}) {
  return [
    entry('e1', 'Poppy', 'reg-a', 'Alice Martin'),
    entry('e2', 'Scout', 'reg-a', 'Jamie Lee'),
    entry('e3', 'Bean', 'reg-b', handlers.bean ?? 'Alice Martin'),
    entry('e4', 'Rex', 'reg-c', 'Sam Poe', 'class-2'),
    entry('e5', 'Fig', 'reg-c', 'Sam Poe', 'class-2'),
  ];
}
const named = new Set(['e1', 'e3', 'e4', 'e5']);

describe('handler clash landing (MYK9-2704)', () => {
  it('lists only the named dogs of a mixed form, not the unrelated dog on it', () => {
    const classes = buildHandlerClashLanding(show(), named);
    const dogs = classes.flatMap(c => c.handlers.flatMap(h => h.entries.map(e => e.entry.dogName)));
    expect(dogs.sort()).toEqual(['Bean', 'Fig', 'Poppy', 'Rex']);
  });

  it('shows two flagged dogs on different forms together under one class and handler', () => {
    const classes = buildHandlerClashLanding(show(), named);
    const classOne = classes.find(c => c.classKey === 'class-1');
    expect(classOne?.handlers).toHaveLength(1);
    expect(classOne?.handlers[0]?.handlerName).toBe('Alice Martin');
    expect(classOne?.handlers[0]?.entries.map(e => e.entry.dogName)).toEqual(['Bean', 'Poppy']);
  });

  it('clears a pair once one dog names someone else and leaves the other pair marked', () => {
    const before = buildHandlerClashLanding(show(), named);
    expect(
      before.flatMap(c => c.handlers.flatMap(h => h.entries)).every(e => e.sharesHandler)
    ).toBe(true);

    const after = buildHandlerClashLanding(show({ bean: 'Jamie Lee' }), named);
    const flag = (dog: string) =>
      after.flatMap(c => c.handlers.flatMap(h => h.entries)).find(e => e.entry.dogName === dog)
        ?.sharesHandler;
    expect(flag('Poppy')).toBe(false);
    expect(flag('Bean')).toBe(false);
    expect(flag('Rex')).toBe(true);
    expect(flag('Fig')).toBe(true);

    const built = buildShowRegistrationPage(
      groupEntriesByShowRegistration(show({ bean: 'Jamie Lee' })),
      {
        queues: ['all'],
        entryIds: [...named],
        pageIndex: 0,
      }
    );
    expect(built.matchingEntryIdsByGroup.get('reg-a')).toEqual([]);
    expect(built.matchingEntryIdsByGroup.get('reg-b')).toEqual([]);
    expect(built.matchingEntryIdsByGroup.get('reg-c')).toEqual(['e4', 'e5']);
  });

  it('renders the named dogs by class and handler, with Change handler one step away', async () => {
    const user = userEvent.setup();
    const onOpenEditEntry = vi.fn();
    const onOpenForm = vi.fn();
    const entries = show();
    render(
      <HandlerClashLanding
        classes={buildHandlerClashLanding(entries, named)}
        groupKeyByEntryId={new Map([['e1', 'reg-a']])}
        focusedKey={null}
        onOpenForm={onOpenForm}
        onOpenEditEntry={onOpenEditEntry}
      />
    );

    expect(screen.queryByText('Scout')).not.toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'CN-A Container Novice A' });
    expect(within(section).getByText('Poppy')).toBeInTheDocument();
    expect(within(section).getByText('Bean')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open entry form for Poppy' }));
    expect(onOpenForm).toHaveBeenCalledWith('reg-a');

    await user.click(screen.getByRole('button', { name: /Actions for Poppy/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Change handler/i }));
    expect(onOpenEditEntry).toHaveBeenCalledWith(entries[0]);
  });
});
