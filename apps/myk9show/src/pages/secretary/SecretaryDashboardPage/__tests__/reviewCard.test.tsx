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
    expect(reviewHeading(group!)).toBe(
      "Review Owner a's entry: Dog a (Novice A) and Maple (Novice A)"
    );
    // MYK9-3189 (S1): the balance in the words the Entry Forms list and the open form use.
    expect(reviewDetail(group!, model)).toBe('2 classes · $0 paid, $45 still due');
  });

  it('states a part-paid balance, never just "payment received" (MYK9-3189)', () => {
    const [group] = groupsOf(
      entry('a', { enrollmentTotalAmount: 27000, enrollmentPaidAmount: 180 })
    );
    const model = buildReviewCardModel([group!]);
    expect(reviewDetail(group!, model)).toBe('1 class · $180 paid, $90 still due');
  });

  it('says amount not available when the form money did not load', () => {
    const [group] = groupsOf(entry('a', { enrollmentTotalAmount: undefined }));
    const model = buildReviewCardModel([group!]);
    expect(reviewDetail(group!, model)).toBe('1 class · amount not available');
  });

  it('names only the entries the buttons decide, each with its classes (MYK9-3189)', () => {
    const [group] = groupsOf(
      entry('w', { dogId: 'dog-willow', dogName: 'Willow', entryStatus: EntryStatus.ACCEPTED }),
      entry('r1', { registrationId: 'reg-w', dogId: 'dog-ranger', dogName: 'Ranger' }),
      entry('r2', {
        registrationId: 'reg-w',
        dogId: 'dog-ranger',
        dogName: 'Ranger',
        classes: [
          { id: 'r2-c', classId: 'c2', name: 'Advanced', number: '2', fee: 45, status: 'entered' },
        ],
      }),
      entry('j', { registrationId: 'reg-w', dogId: 'dog-juni', dogName: 'Juni' }),
      entry('m', { registrationId: 'reg-w', dogId: 'dog-maple', dogName: 'Maple' })
    );
    expect(pendingEntryIds(group!)).toEqual(['r1', 'r2', 'j', 'm']);
    const heading = reviewHeading(group!);
    expect(heading).toBe(
      "Review Owner w's entry: Ranger (Novice A, Advanced), Juni (Novice A) and Maple (Novice A)"
    );
    expect(heading).not.toContain('Willow');
    // The count is of the classes the buttons decide, not the whole form's five.
    expect(reviewDetail(group!, buildReviewCardModel([group!]))).toMatch(/^4 classes · /);
  });

  it('names a class entered on two days once per day (Codex, PR 5395)', () => {
    const day = (id: string, trialDate: string, trialNumber: string) =>
      entry(id, {
        registrationId: 'reg-a',
        dogId: 'dog-maple',
        dogName: 'Maple',
        classes: [
          {
            id: `${id}-c`,
            classId: `c-${id}`,
            name: 'Novice A',
            number: '1',
            fee: 45,
            status: 'entered',
            trialId: `t-${id}`,
            trialDate,
            trialNumber,
          },
        ],
      });
    const [group] = groupsOf(day('a', '2026-11-09', '1'), day('b', '2026-11-10', '2'));
    expect(pendingEntryIds(group!)).toEqual(['a', 'b']);
    expect(reviewHeading(group!)).toBe(
      "Review Owner a's entry: Maple (Novice A on Mon, Nov 9 · Trial 1; Novice A on Tue, Nov 10 · Trial 2)"
    );
  });

  it('names the day of the one still pending when the other day is decided (Codex, PR 5395)', () => {
    const day = (id: string, trialDate: string, overrides: Partial<EntryManagementEntry> = {}) =>
      entry(id, {
        registrationId: 'reg-a',
        dogId: 'dog-maple',
        dogName: 'Maple',
        classes: [
          {
            id: `${id}-c`,
            classId: `c-${id}`,
            name: 'Novice A',
            number: '1',
            fee: 45,
            status: 'entered',
            trialId: `t-${id}`,
            trialDate,
            trialNumber: '1',
          },
        ],
        ...overrides,
      });
    const [group] = groupsOf(
      day('a', '2026-11-09', { entryStatus: EntryStatus.ACCEPTED }),
      day('b', '2026-11-10')
    );
    expect(pendingEntryIds(group!)).toEqual(['b']);
    expect(reviewHeading(group!)).toBe(
      "Review Owner a's entry: Maple (Novice A on Tue, Nov 10 · Trial 1)"
    );
    expect(reviewDetail(group!, buildReviewCardModel([group!]))).toMatch(/^1 class · /);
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
