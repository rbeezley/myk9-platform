import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { ExhibitorNote } from '@/features/exhibitor-notes/exhibitorNotes';
import { ExhibitorNoteCallout } from '@/features/exhibitor-notes/ExhibitorNoteCallout';
import {
  getShowRegistrationQueueCounts,
  groupEntriesByShowRegistration,
  selectShowRegistrationQueue,
} from '../showRegistrationProjection';
import { EntryRegistrationQueue } from '../EntryRegistrationQueue';
import { describeEmptyEntryQueue } from '../entryQueueEmptyState';

function entry(id: string, registrationId: string, ownerId: string): EntryManagementEntry {
  return {
    id,
    registrationId,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName: `Dog ${id}`,
    ownerId,
    ownerName: `Owner ${ownerId}`,
    ownerEmail: `${ownerId}@example.com`,
    handlerName: `Owner ${ownerId}`,
    classes: [
      {
        id,
        classId: `class-${id}`,
        name: 'Container Novice A',
        number: 'CN-A',
        fee: 25,
        status: 'entered',
      },
    ],
    totalFee: 25,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-07-12T13:42:00Z'),
    lastUpdated: new Date('2026-07-12T13:42:00Z'),
    confirmationNumber: registrationId,
  };
}

const NOTE: ExhibitorNote = {
  note: 'Arriving late on Saturday.\nPlease run Poppy last.',
  updatedAt: '2026-12-15T15:00:00Z',
};

function groupsWithNote() {
  return groupEntriesByShowRegistration(
    [
      { ...entry('e1', 'form-1', 'person-1'), enrollmentPayerId: 'person-1' },
      { ...entry('e2', 'form-2', 'person-2'), enrollmentPayerId: 'person-2' },
    ],
    new Map([['person-1', NOTE]])
  );
}

describe('a note from the exhibitor in Entry Management (MYK9-3095)', () => {
  it('rides on the form of the person who wrote it, and on no other', () => {
    const [first, second] = groupsWithNote();

    expect(first?.exhibitorNote).toEqual({ ...NOTE, authorId: 'person-1' });
    expect(second?.exhibitorNote).toBeNull();
  });

  it('is found through the payer of the form when the dogs belong to someone else', () => {
    const [group] = groupEntriesByShowRegistration(
      [{ ...entry('e1', 'form-1', 'owner-x'), enrollmentPayerId: 'person-1' }],
      new Map([['person-1', NOTE]])
    );

    expect(group?.exhibitorNote).toEqual({ ...NOTE, authorId: 'person-1' });
  });

  it("never shows a dog owner's note on a form someone else placed for her dog", () => {
    const [group] = groupEntriesByShowRegistration(
      [{ ...entry('e1', 'form-1', 'owner-x'), enrollmentPayerId: 'person-1' }],
      new Map([['owner-x', NOTE]])
    );

    expect(group?.exhibitorNote).toBeNull();
  });

  it("shows no note when the form's payer is unknown (the enrollment read failed)", () => {
    const [group] = groupEntriesByShowRegistration(
      [{ ...entry('e1', 'form-1', 'owner-x'), enrollmentPayerId: null }],
      new Map([['owner-x', NOTE]])
    );

    expect(group?.exhibitorNote).toBeNull();
  });

  it('the Has a note filter lists exactly the forms with a note, and counts them', () => {
    const groups = groupsWithNote();

    expect(getShowRegistrationQueueCounts(groups)['has-note']).toBe(1);
    expect(selectShowRegistrationQueue(groups, ['has-note']).map(g => g.groupKey)).toEqual([
      'form-1',
    ]);
  });

  it('an empty Has a note filter says so plainly', () => {
    expect(describeEmptyEntryQueue({ queues: ['has-note'], search: '' }, 4, 4).heading).toBe(
      'No notes from exhibitors'
    );
  });

  it('marks the form row, and only that row', () => {
    render(
      <EntryRegistrationQueue
        groups={groupsWithNote()}
        focusedKey={null}
        selectedKeys={new Set()}
        allSelected={false}
        partiallySelected={false}
        onFocus={vi.fn()}
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        rangeStart={1}
        rangeEnd={2}
        total={2}
        pageIndex={0}
        pageCount={1}
        onPageChange={vi.fn()}
      />
    );

    expect(screen.getAllByTestId('exhibitor-note-marker')).toHaveLength(1);
    expect(
      screen.getByRole('listitem', { name: /Owner person-1.*note from exhibitor/ })
    ).toBeTruthy();
    expect(
      screen.queryByRole('listitem', { name: /Owner person-2.*note from exhibitor/ })
    ).toBeNull();
  });

  it('shows the full note, line breaks kept, when the form is opened', () => {
    render(<ExhibitorNoteCallout note={NOTE} />);

    const region = screen.getByRole('region', { name: 'Note from the exhibitor' });
    expect(region.textContent).toContain('Arriving late on Saturday.\nPlease run Poppy last.');
    expect(region.textContent).not.toContain("not the dog's owner");
  });

  it("says so when the note's author placed the form but does not own the dogs", () => {
    render(<ExhibitorNoteCallout note={NOTE} notByDogOwner />);

    expect(screen.getByRole('region', { name: 'Note from the exhibitor' }).textContent).toContain(
      "Left by the person who placed this form, not the dog's owner."
    );
  });
});
