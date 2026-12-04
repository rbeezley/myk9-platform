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
  classId = 'class-1',
  handlerId?: string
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
    ...(handlerId ? { handlerId } : {}),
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
const aliceGroup = 'class-1|name:alice martin|e1,e3';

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

  it('clears a pair once one dog names someone nobody else has, and leaves the other pair marked', () => {
    const after = buildHandlerClashLanding(show({ bean: 'Zed Quill' }), named);
    const flag = (dog: string) =>
      after.flatMap(c => c.handlers.flatMap(h => h.entries)).find(e => e.entry.dogName === dog)
        ?.sharesHandler;
    expect(flag('Poppy')).toBe(false);
    expect(flag('Bean')).toBe(false);
    expect(flag('Rex')).toBe(true);
    expect(flag('Fig')).toBe(true);

    const built = buildShowRegistrationPage(
      groupEntriesByShowRegistration(show({ bean: 'Zed Quill' })),
      { queues: ['all'], entryIds: [...named], pageIndex: 0 }
    );
    expect(built.matchingEntryIdsByGroup.get('reg-a')).toEqual([]);
    expect(built.matchingEntryIdsByGroup.get('reg-b')).toEqual([]);
    expect(built.matchingEntryIdsByGroup.get('reg-c')).toEqual(['e4', 'e5']);
  });

  it('keeps a dog marked when its new handler clashes with a dog the link did not name', () => {
    // Bean moves to Jamie Lee, who already handles Scout in the same class: the Finish list still
    // counts Bean, so it stays marked, and Scout stays off the landing.
    const entries = show({ bean: 'Jamie Lee' });
    const after = buildHandlerClashLanding(entries, named);
    const rows = after.flatMap(c => c.handlers.flatMap(h => h.entries));
    expect(rows.find(e => e.entry.dogName === 'Bean')?.sharesHandler).toBe(true);
    expect(rows.find(e => e.entry.dogName === 'Poppy')?.sharesHandler).toBe(false);
    expect(rows.some(e => e.entry.dogName === 'Scout')).toBe(false);
    // Bean and Scout are the live group, but only Bean is shown: no confirmation for the pair,
    // a link to the updated group instead (Codex round 1, finding 1).
    const handler = after
      .flatMap(c => c.handlers)
      .find(h => h.entries[0]?.entry.dogName === 'Bean');
    expect(handler?.signature).toBeNull();
    expect(handler?.updatedGroupHref).toBe('/shows/show-1/entries?class=class-1&dogs=e2%2Ce3');

    const built = buildShowRegistrationPage(groupEntriesByShowRegistration(entries), {
      queues: ['all'],
      entryIds: [...named],
      pageIndex: 0,
    });
    expect(built.matchingEntryIdsByGroup.get('reg-b')).toEqual(['e3']);
    expect(built.matchingEntryIdsByGroup.get('reg-a')).toEqual([]);
  });

  it('groups by the handler identity the clash rule uses, not the display name', () => {
    const entries = [
      entry('n1', 'Ann One', 'reg-n', 'Ann Carter', 'class-3'),
      entry('n2', 'Ann Two', 'reg-n', 'ann  carter', 'class-3'),
      entry('u1', 'Unk One', 'reg-u', 'Not specified', 'class-4', 'person-1'),
      entry('u2', 'Unk Two', 'reg-u', 'Not specified', 'class-4', 'person-1'),
      entry('u3', 'Unk Three', 'reg-u', 'Not specified', 'class-4', 'person-2'),
      entry('u4', 'Unk Four', 'reg-u', 'Not specified', 'class-4', 'person-2'),
    ];
    const after = buildHandlerClashLanding(entries, new Set(entries.map(e => e.id)));
    const handlersIn = (classKey: string) =>
      after.find(c => c.classKey === classKey)?.handlers.map(h => h.entries.map(e => e.entry.id));
    expect(handlersIn('class-3')).toEqual([['n1', 'n2']]);
    expect(handlersIn('class-4')).toEqual([
      ['u1', 'u2'],
      ['u4', 'u3'],
    ]);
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
        onConfirmShared={vi.fn().mockResolvedValue([])}
        confirming={false}
        offline={false}
        confirmError={null}
        confirmErrorSignature={null}
      />
    );

    expect(screen.queryByText('Scout')).not.toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'CN-A Container Novice A' });
    expect(within(section).getByText('Poppy')).toBeInTheDocument();
    expect(within(section).getByText('Bean')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open entry form for Poppy' }));
    expect(onOpenForm).toHaveBeenCalledWith('reg-a', 'e1');

    await user.click(screen.getByRole('button', { name: /Actions for Poppy/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Change handler/i }));
    expect(onOpenEditEntry).toHaveBeenCalledWith(entries[0]);
  });

  // MYK9-2704 finding 77: a real shared handler can be confirmed, and then it is no longer marked.
  it('offers "These dogs share a handler" with the exact group, and clears a confirmed pair', async () => {
    const user = userEvent.setup();
    const onConfirmShared = vi.fn().mockResolvedValue([]);
    const entries = show();
    const renderLanding = (confirmed: ReadonlySet<string>) =>
      render(
        <HandlerClashLanding
          classes={buildHandlerClashLanding(entries, named, confirmed)}
          groupKeyByEntryId={new Map()}
          focusedKey={null}
          onOpenForm={vi.fn()}
          onOpenEditEntry={vi.fn()}
          onConfirmShared={onConfirmShared}
          confirming={false}
          offline={false}
          confirmError={null}
          confirmErrorSignature={null}
        />
      );
    const first = renderLanding(new Set());
    const buttons = screen.getAllByRole('button', { name: 'These dogs share a handler' });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[0] as HTMLElement);
    expect(onConfirmShared).toHaveBeenCalledWith(aliceGroup);
    first.unmount();

    renderLanding(new Set([aliceGroup]));
    expect(screen.getAllByRole('button', { name: 'These dogs share a handler' })).toHaveLength(1);
    expect(screen.getByText(/Confirmed: these dogs share this handler/)).toBeInTheDocument();
    expect(screen.queryAllByText('Same handler')).toHaveLength(2);

    const built = buildShowRegistrationPage(groupEntriesByShowRegistration(entries), {
      queues: ['all'],
      entryIds: [...named],
      confirmedSharedHandlers: new Set([aliceGroup]),
      pageIndex: 0,
    });
    expect(built.matchingEntryIdsByGroup.get('reg-a')).toEqual([]);
    expect(built.matchingEntryIdsByGroup.get('reg-c')).toEqual(['e4', 'e5']);
  });

  it('counts the group again when it changes after it was confirmed', () => {
    const entries = show({ bean: 'Jamie Lee' });
    const classes = buildHandlerClashLanding(entries, named, new Set([aliceGroup]));
    const handler = classes.find(c => c.classKey === 'class-1')?.handlers[0];
    expect(handler?.confirmed).toBe(false);
  });

  it('shows the link, not the confirm button, when the live group holds a dog not shown', () => {
    render(
      <HandlerClashLanding
        classes={buildHandlerClashLanding(show({ bean: 'Jamie Lee' }), named)}
        groupKeyByEntryId={new Map()}
        focusedKey={null}
        onOpenForm={vi.fn()}
        onOpenEditEntry={vi.fn()}
        onConfirmShared={vi.fn()}
        confirming={false}
        offline={false}
        confirmError={null}
        confirmErrorSignature={null}
      />
    );
    const section = screen.getByRole('region', { name: 'CN-A Container Novice A' });
    expect(
      within(section).queryByRole('button', { name: 'These dogs share a handler' })
    ).toBeNull();
    expect(within(section).getByRole('link', { name: 'See the updated group' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?class=class-1&dogs=e2%2Ce3'
    );
  });

  it('disables confirming offline and says why', () => {
    render(
      <HandlerClashLanding
        classes={buildHandlerClashLanding(show(), named)}
        groupKeyByEntryId={new Map()}
        focusedKey={null}
        onOpenForm={vi.fn()}
        onOpenEditEntry={vi.fn()}
        onConfirmShared={vi.fn()}
        confirming={false}
        offline
        confirmError={null}
        confirmErrorSignature={null}
      />
    );
    for (const button of screen.getAllByRole('button', { name: 'These dogs share a handler' })) {
      expect(button).toBeDisabled();
    }
    expect(
      screen.getAllByText('You are offline. Connect to the internet to confirm this.')
    ).toHaveLength(2);
  });

  it('shows a save error only under the group that was submitted', () => {
    render(
      <HandlerClashLanding
        classes={buildHandlerClashLanding(show(), named)}
        groupKeyByEntryId={new Map()}
        focusedKey={null}
        onOpenForm={vi.fn()}
        onOpenEditEntry={vi.fn()}
        onConfirmShared={vi.fn()}
        confirming={false}
        offline={false}
        confirmError="boom"
        confirmErrorSignature={aliceGroup}
      />
    );
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent('Could not save that: boom');
    const section = screen.getByRole('region', { name: 'CN-A Container Novice A' });
    expect(within(section).getByRole('alert')).toBeInTheDocument();
  });
});
