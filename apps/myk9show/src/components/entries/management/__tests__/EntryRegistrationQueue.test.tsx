import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';
import { ENTRY_QUEUE_STACKED_MAX_WIDTH, EntryRegistrationQueue } from '../EntryRegistrationQueue';

function entry(id: string, registrationId: string, ownerName: string): EntryManagementEntry {
  return {
    id,
    registrationId,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName: id === 'entry-1' ? 'Poppy' : 'Bean',
    ownerName,
    ownerEmail: `${ownerName.toLowerCase().replace(' ', '.')}@example.com`,
    handlerName: ownerName,
    classes: [
      {
        id,
        classId: `class-${id}`,
        name: 'Container Novice A',
        number: 'CN-A',
        fee: 25,
        status: 'entered',
        trialId: 'trial-1',
        trialDate: '2026-11-09',
        trialNumber: '1',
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

/**
 * Stubs window.matchMedia so `useMediaQuery('(min-width: 768px)')` resolves
 * to `matches`. Pass `matches: true` to simulate >=768px (desktop/tablet,
 * non-compact) or `matches: false` to simulate <768px (compact/phone).
 */
function stubMatchMedia(matches: boolean) {
  const original = window.matchMedia;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

/**
 * Feeds `useElementWidth` a measured width. jsdom has no layout, so every
 * `getBoundingClientRect` is 0×0 and the hook leaves its width null — which is
 * exactly how the other tests here stay on the `matchMedia` fallback path.
 */
function stubMeasuredWidth(width: number) {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { ...new DOMRect(0, 0, width, 0), width, toJSON: () => ({}) } as DOMRect;
  };
  return () => {
    Element.prototype.getBoundingClientRect = original;
  };
}

function renderQueue() {
  const groups = groupEntriesByShowRegistration([
    entry('entry-1', 'registration-1', 'Alice Martin'),
    entry('entry-2', 'registration-2', 'Priya Shah'),
  ]);
  const onFocus = vi.fn();
  const onToggle = vi.fn();
  const onToggleAll = vi.fn();
  const result = render(
    <EntryRegistrationQueue
      groups={groups}
      focusedKey="registration-1"
      selectedKeys={new Set(['registration-1'])}
      allSelected={false}
      partiallySelected={true}
      onFocus={onFocus}
      onToggle={onToggle}
      onToggleAll={onToggleAll}
      rangeStart={1}
      rangeEnd={2}
      total={2}
      pageIndex={0}
      pageCount={1}
      onPageChange={vi.fn()}
    />
  );
  return { ...result, groups, onFocus, onToggle, onToggleAll };
}

describe('EntryRegistrationQueue', () => {
  let restoreMatchMedia: (() => void) | undefined;
  let restoreMeasuredWidth: (() => void) | undefined;

  afterEach(() => {
    restoreMatchMedia?.();
    restoreMatchMedia = undefined;
    restoreMeasuredWidth?.();
    restoreMeasuredWidth = undefined;
  });

  describe('desktop layout (viewport >= 768px)', () => {
    it('shows the first dog and how many more, with every dog still readable (MYK9-3247)', () => {
      const groups = groupEntriesByShowRegistration([
        {
          ...entry('entry-1', 'registration-1', 'Mary Smith'),
          dogName: 'Willow',
          armbandNumber: '100',
        },
        { ...entry('entry-2', 'registration-1', 'Mary Smith'), dogName: 'Ranger' },
        { ...entry('entry-3', 'registration-1', 'Mary Smith'), dogName: 'Juni' },
      ]);
      render(
        <EntryRegistrationQueue
          groups={groups}
          focusedKey={null}
          selectedKeys={new Set()}
          allSelected={false}
          partiallySelected={false}
          onFocus={vi.fn()}
          onToggle={vi.fn()}
          onToggleAll={vi.fn()}
          rangeStart={1}
          rangeEnd={1}
          total={1}
          pageIndex={0}
          pageCount={1}
          onPageChange={vi.fn()}
        />
      );

      expect(screen.getByText('Willow #100 + 2 more')).toBeInTheDocument();
      expect(screen.getByText('Willow #100, Ranger, Juni')).toHaveClass('sr-only');
    });

    it('draws no Previous and Next buttons when everything fits on one page (MYK9-3247)', () => {
      renderQueue();

      expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('Showing 1–2 of 2 forms');
    });

    it('marks the focused row persistently and shows one primary action', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('button', { name: 'Review for Alice Martin' })).toHaveAttribute(
        'id',
        'entry-registration-registration-1'
      );
      expect(focused.className).toContain('shadow-[inset_4px_0_0');
      expect(screen.getAllByText('Review')).toHaveLength(2);
      expect(screen.getAllByText('Needs review')).toHaveLength(2);
      // MYK9-3189 (S1): these forms' payment records are not loaded, so no figure is quoted.
      expect(screen.getAllByText('Amount not available')).toHaveLength(2);
      expect(screen.queryByText('Payment due')).not.toBeInTheDocument();
    });

    it('says what is paid and what is still due on a part-paid form (MYK9-3189)', () => {
      restoreMatchMedia = stubMatchMedia(true);
      // $180 paid on a $270 form (total in CENTS, paid in DOLLARS), its entry still in review.
      const partPaid: EntryManagementEntry = {
        ...entry('entry-1', 'registration-1', 'Alice Martin'),
        enrollmentTotalAmount: 27000,
        enrollmentPaidAmount: 180,
      };
      render(
        <EntryRegistrationQueue
          groups={groupEntriesByShowRegistration([partPaid])}
          focusedKey="registration-1"
          selectedKeys={new Set()}
          allSelected={false}
          partiallySelected={false}
          onFocus={vi.fn()}
          onToggle={vi.fn()}
          onToggleAll={vi.fn()}
          rangeStart={1}
          rangeEnd={1}
          total={1}
          pageIndex={0}
          pageCount={1}
          onPageChange={vi.fn()}
        />
      );

      expect(screen.getAllByText('$180 paid, $90 still due').length).toBeGreaterThan(0);
      expect(screen.queryByText('Not paid yet')).not.toBeInTheDocument();
    });

    it('says No balance due on a form whose money covers it, though its entries are stamped pending (MYK9-2724)', () => {
      restoreMatchMedia = stubMatchMedia(true);
      // enrollments.total_amount is CENTS; paid_amount is DOLLARS: $60 paid on a $60 form.
      const covered: EntryManagementEntry = {
        ...entry('entry-1', 'registration-1', 'Alice Martin'),
        entryStatus: EntryStatus.ACCEPTED,
        enrollmentTotalAmount: 6000,
        enrollmentPaidAmount: 60,
      };
      const groups = groupEntriesByShowRegistration([covered]);
      expect(groups[0]?.paymentStatus).toBe(PaymentStatus.PENDING);
      render(
        <EntryRegistrationQueue
          groups={groups}
          focusedKey="registration-1"
          selectedKeys={new Set()}
          allSelected={false}
          partiallySelected={false}
          onFocus={vi.fn()}
          onToggle={vi.fn()}
          onToggleAll={vi.fn()}
          rangeStart={1}
          rangeEnd={1}
          total={1}
          pageIndex={0}
          pageCount={1}
          onPageChange={vi.fn()}
        />
      );

      expect(screen.getByText('No balance due')).toBeInTheDocument();
      expect(screen.queryByText('Not paid yet')).not.toBeInTheDocument();
      expect(screen.queryByText('Payment due')).not.toBeInTheDocument();
    });

    it('never says No balance due when a move-up money root did not load', () => {
      restoreMatchMedia = stubMatchMedia(true);
      const unresolved: EntryManagementEntry = {
        ...entry('entry-1', 'registration-1', 'Alice Martin'),
        entryStatus: EntryStatus.ACCEPTED,
        enrollmentTotalAmount: 6000,
        enrollmentPaidAmount: 60,
        moneyRootUnresolved: true,
      };
      const groups = groupEntriesByShowRegistration([unresolved]);
      render(
        <EntryRegistrationQueue
          groups={groups}
          focusedKey="registration-1"
          selectedKeys={new Set()}
          allSelected={false}
          partiallySelected={false}
          onFocus={vi.fn()}
          onToggle={vi.fn()}
          onToggleAll={vi.fn()}
          rangeStart={1}
          rangeEnd={1}
          total={1}
          pageIndex={0}
          pageCount={1}
          onPageChange={vi.fn()}
        />
      );

      expect(screen.queryByText('No balance due')).not.toBeInTheDocument();
      expect(screen.queryByText('Payment due')).not.toBeInTheDocument();
      expect(screen.queryByText('Resolve payment')).not.toBeInTheDocument();
      expect(screen.getAllByText('Amount not available').length).toBeGreaterThan(0);
    });

    it('still says Payment due for an unresolved move-up beside an independently due sibling', () => {
      restoreMatchMedia = stubMatchMedia(true);
      const unresolved: EntryManagementEntry = {
        ...entry('entry-1', 'registration-1', 'Alice Martin'),
        entryStatus: EntryStatus.ACCEPTED,
        moneyRootUnresolved: true,
      };
      const sibling: EntryManagementEntry = {
        ...entry('entry-2', 'registration-1', 'Alice Martin'),
        entryStatus: EntryStatus.ACCEPTED,
      };
      const groups = groupEntriesByShowRegistration([unresolved, sibling]);
      render(
        <EntryRegistrationQueue
          groups={groups}
          focusedKey="registration-1"
          selectedKeys={new Set()}
          allSelected={false}
          partiallySelected={false}
          onFocus={vi.fn()}
          onToggle={vi.fn()}
          onToggleAll={vi.fn()}
          rangeStart={1}
          rangeEnd={1}
          total={1}
          pageIndex={0}
          pageCount={1}
          onPageChange={vi.fn()}
        />
      );

      expect(screen.getAllByText('Payment due').length).toBeGreaterThan(0);
      expect(screen.queryByText('Amount not available')).not.toBeInTheDocument();
    });

    it('says which trial date, trial number and class each form is for', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      expect(screen.getAllByText('Mon, Nov 9 · Trial 1')).toHaveLength(2);
      expect(screen.getAllByText(/Container Novice A/)).toHaveLength(2);
    });

    it('clicking a row focuses it while its checkbox only changes bulk selection', async () => {
      restoreMatchMedia = stubMatchMedia(true);
      const { user, groups, onFocus, onToggle } = renderQueue();

      await user.click(screen.getByRole('listitem', { name: /priya shah/i }));
      expect(onFocus).toHaveBeenCalledWith(groups[1]);

      await user.click(screen.getByRole('checkbox', { name: /select alice martin/i }));
      expect(onToggle).toHaveBeenCalledWith(groups[0]);
      expect(onFocus).toHaveBeenCalledTimes(1);
    });

    it('exposes a registration-level select-all control', async () => {
      restoreMatchMedia = stubMatchMedia(true);
      const { user, onToggleAll } = renderQueue();

      const checkbox = screen.getByRole('checkbox', { name: /select all entry forms/i });
      expect(checkbox).toHaveAttribute('aria-checked', 'mixed');
      expect(checkbox).toHaveAttribute('data-indeterminate');
      expect(checkbox.className).toContain('before:-inset-[15px]');
      await user.click(checkbox);
      expect(onToggleAll).toHaveBeenCalledTimes(1);
    });

    it('keeps the multi-column grid at 768px and wider', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain('grid-cols-[2.75rem_minmax(0,1.15fr)');
      expect(focused.className).not.toContain('flex-col');
    });

    it('floors the truncating grid tracks at 0 and the review track at its labels', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      // A `minmax(9rem, …)` style floor on every track is what pushed the row's
      // action past the right edge of a sidebar-narrowed column (MYK9-57); the
      // tracks that hold truncating text must be able to shrink all the way down.
      // The review track alone floors at its labels' width so "Needs review" is
      // never clipped (MYK9-1898). That is safe because the grid only renders at
      // ENTRY_QUEUE_STACKED_MAX_WIDTH and up; the rendered geometry (labels whole,
      // actions inside the list) is asserted in e2e/secretary/entryFormsReviewPillFits.
      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain(
        'grid-cols-[2.75rem_minmax(0,1.15fr)_minmax(0,.7fr)_minmax(9.5rem,.7fr)_auto]'
      );
    });

    it('renders each row exactly once', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      expect(screen.getAllByText('Alice Martin')).toHaveLength(1);
    });
  });

  describe('compact layout (viewport < 768px)', () => {
    it('stacks row content instead of rendering the multi-column grid', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain('flex-col');
      expect(focused.className).not.toContain('grid-cols-[2.75rem_minmax(0,1.15fr)');
    });

    it('shows the trial date, number and class in the stacked row too', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      expect(screen.getAllByText('Mon, Nov 9 · Trial 1')).toHaveLength(2);
    });

    it('renders each row exactly once (no CSS-hidden duplicate copy)', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      expect(screen.getAllByText('Alice Martin')).toHaveLength(1);
      expect(screen.getAllByText(/Poppy/)).toHaveLength(1);
    });

    it('does not truncate the exhibitor name or dog summary', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      const name = screen.getByText('Alice Martin');
      const dogSummary = screen.getByText(/Poppy · 1 Entry/);
      expect(name.className).not.toContain('truncate');
      expect(dogSummary.className).not.toContain('truncate');
    });

    it('keeps select-all reachable via a simplified header', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      expect(screen.getByRole('checkbox', { name: /select all on page/i })).toBeVisible();
      expect(screen.getByText('Select all on page')).toBeInTheDocument();
    });

    it('still exposes the review label and action link per row', () => {
      restoreMatchMedia = stubMatchMedia(false);
      renderQueue();

      expect(screen.getAllByText('Needs review')).toHaveLength(2);
      expect(screen.getAllByText('Review')).toHaveLength(2);
    });
  });

  // MYK9-57: at a 768px tablet the persistent manager sidebar leaves this
  // column ~408px, but the viewport media query still reported "desktop", so
  // the grid rendered at its ~616px floor inside a 408px `overflow-hidden`
  // box and put "Review" 9px past the right edge with nothing
  // scrollable between. The layout now follows the measured column width.
  describe('measured column width wins over the viewport (MYK9-57)', () => {
    it('stacks rows when the column is narrower than the grid needs, even on a 768px viewport', () => {
      restoreMatchMedia = stubMatchMedia(true);
      restoreMeasuredWidth = stubMeasuredWidth(408);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain('flex-col');
      expect(focused.className).not.toContain('grid-cols-[2.75rem_minmax(0,1.15fr)');
    });

    it('keeps the row action reachable in that stacked layout', () => {
      restoreMatchMedia = stubMatchMedia(true);
      restoreMeasuredWidth = stubMeasuredWidth(408);
      renderQueue();

      expect(screen.getByRole('button', { name: 'Review for Alice Martin' })).toBeVisible();
    });

    it('keeps the grid when the column is at least as wide as the desktop arrangement guarantees', () => {
      restoreMatchMedia = stubMatchMedia(true);
      restoreMeasuredWidth = stubMeasuredWidth(ENTRY_QUEUE_STACKED_MAX_WIDTH);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain('grid-cols-[2.75rem_minmax(0,1.15fr)');
      expect(focused.className).not.toContain('flex-col');
    });

    it('does not stack a wide column just because the viewport query says compact', () => {
      restoreMatchMedia = stubMatchMedia(false);
      restoreMeasuredWidth = stubMeasuredWidth(900);
      renderQueue();

      const focused = screen.getByRole('listitem', { name: /alice martin/i });
      expect(focused.className).toContain('grid-cols-[2.75rem_minmax(0,1.15fr)');
    });
  });

  describe('row action is a real control', () => {
    it('gives every row an interactive, uniquely named action in both layouts', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      expect(screen.getByRole('button', { name: 'Review for Alice Martin' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review for Priya Shah' })).toBeInTheDocument();
    });

    it('opens the registration from the action without double-firing the row click', async () => {
      restoreMatchMedia = stubMatchMedia(true);
      const { user, groups, onFocus } = renderQueue();

      await user.click(screen.getByRole('button', { name: 'Review for Priya Shah' }));
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onFocus).toHaveBeenCalledWith(groups[1]);
    });

    it('meets the 44px touch-target minimum', () => {
      restoreMatchMedia = stubMatchMedia(true);
      renderQueue();

      const action = screen.getByRole('button', { name: 'Review for Alice Martin' });
      expect(action.className).toContain('min-h-11');
    });
  });
});

/**
 * F18, and the wiring half of it.
 *
 * The channel rules are pinned in `features/payments/__tests__/paymentChannel.test.ts`,
 * which calls the resolver directly. That could not catch what Codex did: by the time a
 * group reaches this component, `payment_status` has already been through
 * `mapPaymentStatus`, which turns the generic `'paid'` into `PAID_ONLINE`. The resolver
 * was therefore never shown a raw `'paid'` in production and the fix was inert on the
 * exact screen the finding was about.
 *
 * These assert the RENDERED label from the real prop shape, so a projection that drops
 * `rawPaymentStatus` or `paymentMethod` fails here rather than looking correct.
 */
function paidEntry(
  overrides: Partial<EntryManagementEntry> & Pick<EntryManagementEntry, 'id'>
): EntryManagementEntry {
  return {
    ...entry(overrides.id, `registration-${overrides.id}`, 'Alice Martin'),
    paidAmount: 25,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    ...overrides,
  };
}

function renderGroupsFor(e: EntryManagementEntry) {
  stubMatchMedia(true);
  return render(
    <EntryRegistrationQueue
      groups={groupEntriesByShowRegistration([e])}
      focusedKey={null}
      selectedKeys={new Set()}
      allSelected={false}
      partiallySelected={false}
      onFocus={vi.fn()}
      onToggle={vi.fn()}
      onToggleAll={vi.fn()}
      rangeStart={1}
      rangeEnd={1}
      total={1}
      pageIndex={0}
      pageCount={1}
      onPageChange={vi.fn()}
    />
  );
}

describe('EntryRegistrationQueue payment channel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not claim "Paid online" when no method was recorded', () => {
    // 1,228 staging rows look exactly like this: status 'paid', method null.
    renderGroupsFor(
      paidEntry({ id: 'entry-unknown', rawPaymentStatus: 'paid', paymentMethod: null })
    );

    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText('Paid online')).toBeNull();
  });

  it('names the cheque a secretary actually recorded', () => {
    renderGroupsFor(
      paidEntry({ id: 'entry-check', rawPaymentStatus: 'paid', paymentMethod: 'check' })
    );

    expect(screen.getByText('Paid by check')).toBeInTheDocument();
  });

  it('still says "Paid online" for a genuine card payment', () => {
    renderGroupsFor(
      paidEntry({ id: 'entry-card', rawPaymentStatus: 'paid', paymentMethod: 'credit_card' })
    );

    expect(screen.getByText('Paid online')).toBeInTheDocument();
  });
});

describe('EntryRegistrationQueue empty state', () => {
  const renderEmpty = (emptyCopy?: { heading: string; body: string }) => {
    stubMatchMedia(true);
    return render(
      <EntryRegistrationQueue
        groups={[]}
        focusedKey={null}
        selectedKeys={new Set()}
        allSelected={false}
        partiallySelected={false}
        onFocus={vi.fn()}
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        rangeStart={0}
        rangeEnd={0}
        total={0}
        {...(emptyCopy ? { emptyCopy } : {})}
        pageIndex={0}
        pageCount={1}
        onPageChange={vi.fn()}
      />
    );
  };

  it('names the count in All instead of telling the secretary to try another queue', () => {
    renderEmpty({ heading: 'Nothing needs review', body: '14 entry forms are in All.' });

    expect(screen.getByText('Nothing needs review')).toBeInTheDocument();
    expect(screen.getByText('14 entry forms are in All.')).toBeInTheDocument();
    expect(screen.queryByText(/another queue/)).toBeNull();
  });

  it('falls back to a plain sentence with no queue wording', () => {
    renderEmpty();

    expect(screen.getByText('No entry forms match this search or filter.')).toBeInTheDocument();
  });
});

describe('EntryRegistrationQueue expired wait-list offer', () => {
  it.each([
    ['promotion-expired', true],
    ['submitted', false],
  ])('a %s entry: the row says the offer expired is %s', (rawEntryStatus, said) => {
    render(
      <EntryRegistrationQueue
        groups={groupEntriesByShowRegistration([
          { ...entry('entry-1', 'registration-1', 'Alice Martin'), rawEntryStatus },
        ])}
        focusedKey={null}
        selectedKeys={new Set()}
        allSelected={false}
        partiallySelected={false}
        onFocus={vi.fn()}
        onToggle={vi.fn()}
        onToggleAll={vi.fn()}
        rangeStart={1}
        rangeEnd={1}
        total={1}
        pageIndex={0}
        pageCount={1}
        onPageChange={vi.fn()}
      />
    );
    expect(screen.queryByText('Waitlist offer expired') !== null).toBe(said);
  });
});

describe('EntryRegistrationQueue run-out wait-list offer money (MYK9-3905)', () => {
  it.each([
    ['still waiting on the secretary', false],
    ['replaced by a newer entry', true],
  ])('owes nothing on a formless offer %s', (_case, supersededOffer) => {
    renderGroupsFor({
      ...entry('entry-1', '', 'Alice Martin'),
      totalFee: 30,
      rawEntryStatus: 'promotion-expired',
      ...(supersededOffer ? { supersededOffer: true as const } : {}),
    });

    expect(screen.getByText('Nothing due')).toBeInTheDocument();
    expect(screen.queryByText(/still due/)).toBeNull();
    expect(screen.queryByText('Not paid yet')).toBeNull();
  });
});
