import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import {
  buildShowRegistrationPage,
  getScopedShowRegistrationQueueCounts,
  getShowRegistrationQueueCounts,
  getVisiblePageSelectionState,
  paginateShowRegistrations,
  groupEntriesByShowRegistration,
  searchShowRegistrationGroups,
  selectShowRegistrationQueue,
} from '../showRegistrationProjection';

function entry(
  overrides: Partial<EntryManagementEntry> & Pick<EntryManagementEntry, 'id' | 'dogId' | 'dogName'>
): EntryManagementEntry {
  return {
    registrationId: 'registration-1',
    entryNumber: overrides.id,
    showId: 'show-1',
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName: 'Alice Martin',
    classes: [
      {
        id: overrides.id,
        classId: `class-${overrides.id}`,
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
    ...overrides,
  };
}

function sharedClass(id: string): EntryManagementEntry['classes'] {
  return [
    {
      id,
      classId: 'class-shared',
      name: 'Container Novice A',
      number: 'CN-A',
      fee: 25,
      status: 'entered',
    },
  ];
}

describe('groupEntriesByShowRegistration', () => {
  it('renders one registration group while preserving each child Entry handler', () => {
    const groups = groupEntriesByShowRegistration([
      entry({ id: 'entry-1', dogId: 'dog-1', dogName: 'Poppy' }),
      entry({
        id: 'entry-2',
        dogId: 'dog-2',
        dogName: 'Scout',
        handlerName: 'Jamie Lee',
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      groupKey: 'registration-1',
      exhibitorName: 'Alice Martin',
      exhibitorEmail: 'alice@example.com',
      dogCount: 2,
      entryCount: 2,
    });
    expect(groups[0]?.entries.map(item => [item.dogName, item.handlerName])).toEqual([
      ['Poppy', 'Alice Martin'],
      ['Scout', 'Jamie Lee'],
    ]);
  });

  it('groups registration-less online Entries by payment intent and isolates keyless Entries', () => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: 'online-1',
        dogId: 'dog-1',
        dogName: 'Poppy',
        registrationId: '',
        stripePaymentIntentId: 'pi-shared',
      }),
      entry({
        id: 'online-2',
        dogId: 'dog-2',
        dogName: 'Scout',
        registrationId: '',
        stripePaymentIntentId: 'pi-shared',
      }),
      entry({
        id: 'mail-1',
        dogId: 'dog-3',
        dogName: 'Bean',
        registrationId: '',
      }),
      entry({
        id: 'mail-2',
        dogId: 'dog-4',
        dogName: 'Juni',
        registrationId: '',
      }),
    ]);

    expect(groups.map(group => [group.groupKey, group.entryCount])).toEqual([
      ['pi:pi-shared', 2],
      ['entry:mail-1', 1],
      ['entry:mail-2', 1],
    ]);
  });

  it('uses the same group predicates for queue counts and oldest-first results', () => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: 'review-1',
        dogId: 'dog-review',
        dogName: 'Poppy',
        registrationId: 'registration-review',
        submittedAt: new Date('2026-07-10T13:00:00Z'),
      }),
      entry({
        id: 'missing-1',
        dogId: 'dog-missing',
        dogName: 'Scout',
        registrationId: 'registration-mixed',
        entryStatus: EntryStatus.MISSING_INFO,
        rawEntryStatus: EntryStatus.MISSING_INFO,
        submittedAt: new Date('2026-07-11T13:00:00Z'),
      }),
      entry({
        id: 'payment-1',
        dogId: 'dog-payment',
        dogName: 'Scout',
        registrationId: 'registration-mixed',
        entryStatus: EntryStatus.ACCEPTED,
        paymentStatus: PaymentStatus.PENDING,
        submittedAt: new Date('2026-07-11T13:00:00Z'),
      }),
      entry({
        id: 'clear-1',
        dogId: 'dog-clear',
        dogName: 'Bean',
        registrationId: 'registration-clear',
        entryStatus: EntryStatus.ACCEPTED,
        paymentStatus: PaymentStatus.PAID_ONLINE,
        submittedAt: new Date('2026-07-09T13:00:00Z'),
      }),
    ]);

    expect(getShowRegistrationQueueCounts(groups)).toEqual({
      'needs-review': 1,
      'missing-information': 1,
      'payment-due': 1,
      'has-note': 0,
      all: 3,
    });
    expect(
      selectShowRegistrationQueue(groups, ['needs-review']).map(group => group.groupKey)
    ).toEqual(['registration-review']);
    expect(selectShowRegistrationQueue(groups, ['missing-information'])[0]?.groupKey).toBe(
      'registration-mixed'
    );
    expect(selectShowRegistrationQueue(groups, ['payment-due'])[0]?.groupKey).toBe(
      'registration-mixed'
    );
    // Several queues are a union, not a sum: the mixed form needs both and is listed once.
    expect(
      selectShowRegistrationQueue(groups, ['missing-information', 'payment-due']).map(
        group => group.groupKey
      )
    ).toEqual(['registration-mixed']);
    // All lists forms needing attention first (missing info, then review), the rest after.
    expect(selectShowRegistrationQueue(groups, ['all']).map(group => group.groupKey)).toEqual([
      'registration-mixed',
      'registration-review',
      'registration-clear',
    ]);
    expect(
      groups.find(group => group.groupKey === 'registration-mixed')?.recommendedAction
    ).toEqual({
      id: 'resolve-missing-information',
      label: 'Resolve missing information',
      affectedEntryIds: ['missing-1'],
    });
  });

  it('sorts forms needing attention first (missing info, review, payment, rest), then by submission time, before paginating', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 6, day, 12));
    const accepted = {
      entryStatus: EntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PAID_ONLINE,
    };
    const entries = [
      // 51 clear forms, all older than the forms that need attention.
      ...Array.from({ length: 51 }, (_, index) =>
        entry({
          id: `clear-${index}`,
          registrationId: `reg-clear-${index}`,
          dogId: `dog-clear-${index}`,
          dogName: `Clear ${index}`,
          ...accepted,
          submittedAt: new Date(Date.UTC(2026, 5, 1, 12, index)),
        })
      ),
      entry({
        id: 'pay-new',
        registrationId: 'reg-pay-new',
        dogId: 'dog-pay-new',
        dogName: 'Pay new',
        entryStatus: EntryStatus.ACCEPTED,
        submittedAt: at(20),
      }),
      entry({
        id: 'pay-old',
        registrationId: 'reg-pay-old',
        dogId: 'dog-pay-old',
        dogName: 'Pay old',
        entryStatus: EntryStatus.ACCEPTED,
        submittedAt: at(5),
      }),
      entry({
        id: 'review-new',
        registrationId: 'reg-review-new',
        dogId: 'dog-review-new',
        dogName: 'Review new',
        submittedAt: at(21),
      }),
      entry({
        id: 'missing-new',
        registrationId: 'reg-missing-new',
        dogId: 'dog-missing-new',
        dogName: 'Missing new',
        entryStatus: EntryStatus.MISSING_INFO,
        rawEntryStatus: EntryStatus.MISSING_INFO,
        submittedAt: at(22),
      }),
    ];
    const groups = groupEntriesByShowRegistration(entries);

    const built = buildShowRegistrationPage(groups, { queues: ['all'], pageIndex: 0 });

    // Page 1 starts with the four forms that need attention, though the clear forms are older.
    expect(built.page.items.slice(0, 4).map(group => group.groupKey)).toEqual([
      'reg-missing-new',
      'reg-review-new',
      'reg-pay-old',
      'reg-pay-new',
    ]);
    expect(built.page.items[4]?.groupKey).toBe('reg-clear-0');
    expect(built.page.items).toHaveLength(50);
    // The searched list follows the same order.
    const searched = buildShowRegistrationPage(groups, {
      queues: ['all'],
      search: 'new',
      pageIndex: 0,
    });
    expect(searched.page.items.map(group => group.groupKey)).toEqual([
      'reg-missing-new',
      'reg-review-new',
      'reg-pay-new',
    ]);
  });

  it('lists exactly the forms holding the entries a link names, and marks those dogs (MYK9-2704)', () => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: 'a1',
        registrationId: 'reg-a',
        dogId: 'dog-a1',
        dogName: 'Biscuit',
        classes: sharedClass('a1'),
        entryStatus: EntryStatus.ACCEPTED,
        rawEntryStatus: 'accepted',
      }),
      entry({
        id: 'a2',
        registrationId: 'reg-a',
        dogId: 'dog-a2',
        dogName: 'Pepper',
        classes: sharedClass('a2'),
        entryStatus: EntryStatus.ACCEPTED,
        rawEntryStatus: 'accepted',
      }),
      entry({ id: 'b1', registrationId: 'reg-b', dogId: 'dog-b1', dogName: 'Other' }),
    ]);

    const built = buildShowRegistrationPage(groups, {
      queues: ['all'],
      entryIds: ['a1', 'a2'],
      pageIndex: 0,
    });

    expect(built.page.items.map(group => group.groupKey)).toEqual(['reg-a']);
    expect(built.matchingEntryIdsByGroup.get('reg-a')).toEqual(['a1', 'a2']);
  });

  it('paginates an already-filtered registration result set with an exact range', () => {
    const groups = groupEntriesByShowRegistration(
      Array.from({ length: 51 }, (_, index) =>
        entry({
          id: `entry-${index + 1}`,
          registrationId: `registration-${index + 1}`,
          dogId: `dog-${index + 1}`,
          dogName: `Dog ${index + 1}`,
          submittedAt: new Date(Date.UTC(2026, 6, 1, 12, index)),
        })
      )
    );

    expect(paginateShowRegistrations(groups, 1)).toMatchObject({
      total: 51,
      pageIndex: 1,
      pageCount: 2,
      rangeStart: 51,
      rangeEnd: 51,
    });
    expect(paginateShowRegistrations(groups, 1).items[0]?.groupKey).toBe('registration-51');
  });

  it.each([
    ['Alice', 'entry-search'],
    ['alice@example.com', 'entry-search'],
    ['Poppy', 'entry-search'],
    ['Jamie Lee', 'entry-search'],
    ['208', 'entry-search'],
    ['SW-1048', 'entry-search'],
    ['E-700', 'entry-search'],
    ['Interior Advanced', 'entry-search'],
  ])('finds a registration by "%s" and identifies its matching child Entry', (query, entryId) => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: entryId,
        dogId: 'dog-search',
        dogName: 'Poppy',
        handlerName: 'Jamie Lee',
        armbandNumber: '208',
        confirmationNumber: 'SW-1048',
        entryNumber: 'E-700',
        classes: [
          {
            id: entryId,
            classId: 'class-interior-advanced',
            name: 'Interior Advanced',
            number: 'IA',
            fee: 25,
            status: 'entered',
          },
        ],
      }),
      entry({
        id: 'entry-other',
        dogId: 'dog-other',
        dogName: 'Bean',
        ownerName: 'Priya Shah',
        ownerEmail: 'priya@example.com',
        handlerName: 'Priya Shah',
        registrationId: 'registration-other',
      }),
    ]);

    const results = searchShowRegistrationGroups(groups, query);

    expect(results).toHaveLength(1);
    expect(results[0]?.group.groupKey).toBe('registration-1');
    expect(results[0]?.matchingEntryIds).toEqual([entryId]);
  });

  it('finds a dog by its registered name when the card shows its call name (MYK9-1733)', () => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: 'entry-reg',
        dogId: 'dog-reg',
        dogName: 'Poppy',
        dogRegisteredName: 'Meadowbrook Poppy Seed',
      }),
    ]);

    expect(searchShowRegistrationGroups(groups, 'meadowbrook')[0]?.matchingEntryIds).toEqual([
      'entry-reg',
    ]);
  });

  it('applies queue and scope before pagination while search uses the whole show', () => {
    const groups = groupEntriesByShowRegistration([
      entry({
        id: 'trial-1-entry',
        registrationId: 'registration-trial-1',
        dogId: 'dog-trial-1',
        dogName: 'Poppy',
        classes: [
          {
            id: 'trial-1-entry',
            classId: 'class-trial-1',
            name: 'Container Novice A',
            number: 'CN-A',
            fee: 25,
            status: 'entered',
          },
        ],
      }),
      entry({
        id: 'trial-2-entry',
        registrationId: 'registration-trial-2',
        dogId: 'dog-trial-2',
        dogName: 'Scout',
        classes: [
          {
            id: 'trial-2-entry',
            classId: 'class-trial-2',
            name: 'Interior Advanced',
            number: 'IA',
            fee: 25,
            status: 'entered',
          },
        ],
      }),
    ]);

    const scoped = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      trialClassIds: ['class-trial-1'],
      pageIndex: 0,
    });
    const searched = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      trialClassIds: ['class-trial-1'],
      search: 'Scout',
      pageIndex: 0,
    });

    expect(scoped.page.items.map(group => group.groupKey)).toEqual(['registration-trial-1']);
    expect(searched.page.items.map(group => group.groupKey)).toEqual(['registration-trial-2']);
    expect(searched.matchingEntryIdsByGroup.get('registration-trial-2')).toEqual(['trial-2-entry']);

    // A picked class narrows WITHIN the selected trials (settled rule 12): a Trial 2 class under
    // a Trial 1 scope shows nothing, never Trial 2's forms under the Trial 1 chip.
    const crossTrial = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      classIds: ['class-trial-2'],
      trialClassIds: ['class-trial-1'],
      pageIndex: 0,
    });
    expect(crossTrial.page.items).toEqual([]);
    const inTrial = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      classIds: ['class-trial-1', 'class-trial-2'],
      trialClassIds: ['class-trial-1'],
      pageIndex: 0,
    });
    expect(inTrial.page.items.map(group => group.groupKey)).toEqual(['registration-trial-1']);
  });

  it("lists one dog's search matches in trial order, not submission order (MYK9-3105)", () => {
    const inTrial = (id: string, trialNumber: string, trialDate: string, submitted: string) =>
      entry({
        id,
        registrationId: `registration-${id}`,
        dogId: 'dog-willow',
        dogName: 'Willow',
        submittedAt: new Date(submitted),
        classes: [
          {
            id,
            classId: `class-${id}`,
            name: 'Container Novice A',
            number: 'CN-A',
            fee: 25,
            status: 'entered',
            trialNumber,
            trialDate,
          },
        ],
      });
    const groups = groupEntriesByShowRegistration([
      inTrial('t5', 'Trial 5', '2026-12-14', '2026-07-01T10:00:00Z'),
      inTrial('t1', 'Trial 1', '2026-12-14', '2026-07-03T10:00:00Z'),
      inTrial('t3', 'Trial 3', '2026-12-14', '2026-07-02T10:00:00Z'),
    ]);

    const searched = buildShowRegistrationPage(groups, {
      queues: ['all'],
      search: 'Willow',
      pageIndex: 0,
    });

    expect(searched.page.items.map(group => group.groupKey)).toEqual([
      'registration-t1',
      'registration-t3',
      'registration-t5',
    ]);
  });

  it('treats an explicitly selected Trial with no loaded Classes as an empty scope', () => {
    const groups = groupEntriesByShowRegistration([
      entry({ id: 'entry-1', dogId: 'dog-1', dogName: 'Poppy' }),
    ]);

    const scoped = buildShowRegistrationPage(groups, {
      queues: ['all'],
      trialClassIds: [],
      pageIndex: 0,
    });

    expect(scoped.page.items).toEqual([]);
    expect(getScopedShowRegistrationQueueCounts(groups, [], [])).toEqual({
      'needs-review': 0,
      'missing-information': 0,
      'payment-due': 0,
      'has-note': 0,
      all: 0,
    });
  });

  it('derives select-all state from the visible page, not unseen registrations', () => {
    const groups = groupEntriesByShowRegistration([
      entry({ id: 'entry-1', registrationId: 'registration-1', dogId: 'dog-1', dogName: 'Poppy' }),
      entry({ id: 'entry-2', registrationId: 'registration-2', dogId: 'dog-2', dogName: 'Scout' }),
    ]);

    expect(getVisiblePageSelectionState([groups[0]!], new Set(['registration-2']))).toEqual({
      allSelected: false,
      partiallySelected: false,
    });
    expect(getVisiblePageSelectionState([groups[0]!], new Set(['registration-1']))).toEqual({
      allSelected: true,
      partiallySelected: false,
    });
  });

  it('projects, queues, paginates, and searches 1,000 child Entries locally', () => {
    const entries = Array.from({ length: 1_000 }, (_, index) =>
      entry({
        id: `entry-${index}`,
        registrationId: `registration-${index}`,
        dogId: `dog-${index}`,
        dogName: `Performance Dog ${index}`,
      })
    );
    const startedAt = performance.now();
    const groups = groupEntriesByShowRegistration(entries);
    const page = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      pageIndex: 0,
    });
    const searched = buildShowRegistrationPage(groups, {
      queues: ['needs-review'],
      search: 'Performance Dog 999',
      pageIndex: 0,
    });
    const elapsed = performance.now() - startedAt;

    expect(groups).toHaveLength(1_000);
    expect(page.page.items).toHaveLength(50);
    expect(page.page.total).toBe(1_000);
    expect(searched.page.items.map(group => group.groupKey)).toEqual(['registration-999']);
    expect(elapsed).toBeLessThan(1_000);
  });
});

describe('payment-due queue counts forms that still owe (MYK9-2724)', () => {
  // enrollments.total_amount is CENTS; paid_amount is DOLLARS. A $60 form holding $30 has both
  // entries stamped pending by the server cascade.
  const form = (paidAmount: number) => [
    entry({
      id: 'e1',
      dogId: 'd1',
      dogName: 'Mabel',
      entryStatus: EntryStatus.ACCEPTED,
      enrollmentTotalAmount: 6000,
      enrollmentPaidAmount: paidAmount,
    }),
    entry({
      id: 'e2',
      dogId: 'd2',
      dogName: 'Poppy',
      entryStatus: EntryStatus.ACCEPTED,
      enrollmentTotalAmount: 6000,
      enrollmentPaidAmount: paidAmount,
    }),
  ];

  it('lists a part-paid form once', () => {
    const groups = groupEntriesByShowRegistration(form(30));
    expect(getShowRegistrationQueueCounts(groups)['payment-due']).toBe(1);
  });

  it('does not list a form whose money covers its entries', () => {
    const groups = groupEntriesByShowRegistration(form(60));
    expect(getShowRegistrationQueueCounts(groups)['payment-due']).toBe(0);
    expect(selectShowRegistrationQueue(groups, ['payment-due'])).toEqual([]);
  });

  it('shows a covered form as settled in every view, not only the queue', () => {
    const [group] = groupEntriesByShowRegistration(form(60));
    expect(group?.attentionReasons).not.toContain('payment_due');
    expect(group?.recommendedAction.id).toBe('view-registration');
  });
});

describe('an unresolved move-up never asserts a debt (MYK9-2740)', () => {
  const moveUp = (id: string) =>
    entry({
      id,
      dogId: `dog-${id}`,
      dogName: 'Mabel',
      entryStatus: EntryStatus.ACCEPTED,
      moneyRootUnresolved: true,
      movedFromEntryId: 'source-entry',
    });

  it('drops payment_due and Resolve payment for the unresolved destination', () => {
    const [group] = groupEntriesByShowRegistration([moveUp('e1')]);
    expect(group?.attentionReasons).not.toContain('payment_due');
    expect(group?.recommendedAction.id).toBe('view-registration');
    expect(selectShowRegistrationQueue([group!], ['payment-due'])).toEqual([]);
  });

  it('keeps a sibling entry on the same form that is independently due', () => {
    const sibling = entry({
      id: 'e2',
      dogId: 'dog-e2',
      dogName: 'Poppy',
      entryStatus: EntryStatus.ACCEPTED,
    });
    const [group] = groupEntriesByShowRegistration([moveUp('e1'), sibling]);
    expect(group?.attentionReasons).toContain('payment_due');
    expect(group?.recommendedAction).toMatchObject({
      id: 'resolve-payment',
      affectedEntryIds: ['e2'],
    });
  });
});
