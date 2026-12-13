import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { groupEntriesByShowRegistration } from '@/components/entries/management/showRegistrationProjection';
import { ReviewEntriesCard } from '../ReviewEntriesCard';
import {
  buildReviewCardModel,
  canDeclineOnCard,
  pendingEntryIds,
  reviewDetail,
  reviewHeading,
  reviewResultLine,
} from '../reviewCardModel';

function entry(id: string, overrides: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id,
    registrationId: `reg-${id}`,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName: `Dog ${id}`,
    ownerName: `Owner ${id}`,
    ownerEmail: 'exhibitor@example.com',
    handlerName: 'Handler',
    classes: [
      { id: `${id}-c`, classId: 'c1', name: 'Novice A', number: '1', fee: 45, status: 'entered' },
    ],
    totalFee: 45,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date(2026, 6, 1),
    lastUpdated: new Date(2026, 6, 1),
    // The enrollment row loaded, so the form's money is known.
    enrollmentTotalAmount: 4500,
    enrollmentPaidAmount: 0,
    ...overrides,
  };
}

const groupsOf = (...entries: EntryManagementEntry[]) => groupEntriesByShowRegistration(entries);

describe('buildReviewCardModel', () => {
  it('picks the oldest answerable form and counts the ones it can answer', () => {
    const model = buildReviewCardModel(
      groupsOf(
        entry('new', { submittedAt: new Date(2026, 6, 5) }),
        entry('old', { submittedAt: new Date(2026, 6, 2) })
      )
    );
    expect(model.next?.exhibitorName).toBe('Owner old');
    expect(model.answerable).toBe(2);
    expect(model.waiting).toBe(2);
  });

  it('never answers a form that is also missing information, but still counts it as waiting', () => {
    const model = buildReviewCardModel(
      groupsOf(
        entry('p'),
        entry('m', { registrationId: 'reg-p', entryStatus: EntryStatus.MISSING_INFO })
      )
    );
    expect(model.next).toBeNull();
    expect(model.waiting).toBe(1);
  });

  it('ignores forms already decided', () => {
    const model = buildReviewCardModel(groupsOf(entry('a', { entryStatus: EntryStatus.ACCEPTED })));
    expect(model.waiting).toBe(0);
    expect(model.next).toBeNull();
  });
});

describe('Decline on the card', () => {
  it('is offered on a form with no money received', () => {
    const [group] = groupsOf(entry('a'));
    expect(canDeclineOnCard(group!)).toBe(true);
  });

  it('is not offered on a form that holds money, because Decline queues no refund', () => {
    const [group] = groupsOf(entry('a', { enrollmentPaidAmount: 45 }));
    expect(canDeclineOnCard(group!)).toBe(false);
  });

  it('is not offered when the form money did not load', () => {
    const [group] = groupsOf(entry('a', { enrollmentTotalAmount: undefined }));
    expect(canDeclineOnCard(group!)).toBe(false);
  });
});

describe('wording', () => {
  it('names the exhibitor, the dogs and the money fact', () => {
    const [group] = groupsOf(
      entry('a'),
      entry('a2', { registrationId: 'reg-a', dogName: 'Maple' })
    );
    const model = buildReviewCardModel([group!]);
    expect(reviewHeading(group!)).toBe("Review Owner a's entry: Dog a and Maple");
    expect(reviewDetail(group!, model)).toBe('2 classes · not paid yet');
  });

  it('only decides the entries still pending', () => {
    const [group] = groupsOf(
      entry('a'),
      entry('a2', { registrationId: 'reg-a', entryStatus: EntryStatus.ACCEPTED })
    );
    expect(pendingEntryIds(group!)).toEqual(['a']);
  });
});

describe('ReviewEntriesCard', () => {
  function renderCard(options: { paid?: boolean; offline?: boolean; busy?: boolean } = {}) {
    const onChoose = vi.fn();
    const [group] = groupsOf(entry('a', options.paid ? { enrollmentPaidAmount: 45 } : {}));
    render(
      <MemoryRouter>
        <ReviewEntriesCard
          showName="Spring Classic"
          model={buildReviewCardModel([group!])}
          openHref="/shows/show-1/entries?attention=pending&mode=review"
          offline={options.offline ?? false}
          busy={options.busy ?? false}
          onChoose={onChoose}
        />
      </MemoryRouter>
    );
    return { onChoose, group: group! };
  }

  it('offers Accept first, then Waitlist, Decline and the Open entry link', () => {
    renderCard();
    const labels = screen.getAllByRole('button').map(button => button.textContent);
    expect(labels).toEqual(['Accept 1 entry', 'Waitlist 1 entry', 'Decline 1 entry']);
    expect(screen.getByRole('link', { name: 'Open entry' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?attention=pending&mode=review'
    );
  });

  it('hands the form and the choice to the caller', async () => {
    const { onChoose, group } = renderCard();
    await userEvent.click(screen.getByRole('button', { name: /^Waitlist \d+ entr/ }));
    expect(onChoose).toHaveBeenCalledWith('waitlist', group);
  });

  it('names the show in the detail line', () => {
    renderCard();
    expect(screen.getByText(/^Spring Classic · /)).toBeInTheDocument();
  });

  it('leaves out Decline on a paid form', () => {
    renderCard({ paid: true });
    expect(screen.queryByRole('button', { name: /^Decline \d+ entr/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Accept \d+ entr/ })).toBeEnabled();
  });

  it('disables the buttons offline and says why, keeping the link', () => {
    renderCard({ offline: true });
    expect(screen.getByRole('button', { name: /^Accept \d+ entr/ })).toBeDisabled();
    expect(screen.getByText(/offline: reviews need a connection/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open entry' })).toBeInTheDocument();
  });

  it('disables the buttons while a write is running', () => {
    renderCard({ busy: true });
    expect(screen.getByRole('button', { name: /^Accept \d+ entr/ })).toBeDisabled();
  });
});

describe('reviewResultLine (MYK9-2963)', () => {
  it('says what changed, then what is left, at 0, 1 and many', () => {
    expect(reviewResultLine('accept', 3, 2)).toBe('3 entries accepted. 2 forms still need review.');
    expect(reviewResultLine('waitlist', 1, 1)).toBe(
      '1 entry waitlisted. 1 form still needs review.'
    );
    expect(reviewResultLine('decline', 2, 0)).toBe(
      "2 entries declined. No entries to review. You're caught up."
    );
  });
});
