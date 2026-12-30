import { describe, expect, it } from 'vitest';
import { calculateWhatIsLeft } from '@/features/show-closeout/whatIsLeft';
import type { ShowDayReconciliationEntry } from '@/features/show-workbench/showDayReconciliationSummary';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { Dog } from '@/types/dog-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import {
  findHeldEntries,
  findOpenWaitlistSpots,
  findRefundsToDecide,
  type WaitlistSpotClass,
  type WaitlistSpotEntry,
} from '..';

describe('findRefundsToDecide', () => {
  const online = { payment_method: 'online' } as const;
  const entries: ShowDayReconciliationEntry[] = [
    {
      ...online,
      id: 'pulled-paid',
      entry_status: 'scratched',
      payment_status: 'paid',
      entry_fee: 25,
    },
    { ...online, id: 'pulled-refunded', entry_status: 'scratched', payment_status: 'refunded' },
    {
      ...online,
      id: 'withdrawn-paid',
      entry_status: 'withdrawn',
      payment_status: 'paid',
      withdrawal_reason_code: 'in_season',
    },
    { ...online, id: 'removed-paid', entry_status: 'withdrawn', payment_status: 'PAID' },
    { ...online, id: 'absent-paid', entry_status: 'absent', payment_status: 'paid' },
    // MYK9-2099: a decision already made is never "to decide".
    {
      ...online,
      id: 'pulled-denied',
      entry_status: 'scratched',
      payment_status: 'paid',
      refund_decision: 'denied',
    },
    {
      ...online,
      id: 'absent-refund-issued',
      entry_status: 'absent',
      payment_status: 'paid',
      refund_amount: 25,
    },
    { ...online, id: 'pulled-unpaid', entry_status: 'scratched', payment_status: 'pending' },
    { ...online, id: 'running-paid', entry_status: 'confirmed', payment_status: 'paid' },
    // A check-in "pulled" flag on an entry still entered is not a pull yet.
    {
      ...online,
      id: 'flagged-paid',
      entry_status: 'confirmed',
      check_in_status: 'pulled',
      payment_status: 'paid',
    },
    { id: 'removed-paid-cash', entry_status: 'withdrawn', payment_status: 'paid' },
  ];

  it('counts paid pulls, withdrawals, removals and no-shows, with the rows it counted', () => {
    const list = findRefundsToDecide(entries);
    expect(list.rows.map(row => row.entry.id)).toEqual([
      'pulled-paid',
      'withdrawn-paid',
      'removed-paid',
      'absent-paid',
    ]);
    expect(list.rows.map(row => row.removal)).toEqual(['pulled', 'withdrawn', 'removed', 'absent']);
    expect(list.count).toBe(list.rows.length);
  });

  it('does not count a denied pull', () => {
    const denied = entries.filter(entry => entry.id === 'pulled-denied');
    expect(findRefundsToDecide(denied).count).toBe(0);
  });

  it("equals Finish the show's refund line on the same fixture", () => {
    const left = calculateWhatIsLeft({
      classes: [],
      trials: [],
      entries,
      incidents: null,
      submissions: null,
    });
    const line = left.lines.find(candidate => candidate.kind === 'refund-review');
    expect(findRefundsToDecide(entries).count).toBe(4);
    expect(line?.count).toBe(findRefundsToDecide(entries).count);
    expect(left.refundReview.count).toBe(findRefundsToDecide(entries).count);
  });

  it('is empty when nothing is waiting', () => {
    expect(findRefundsToDecide([])).toEqual({ count: 0, rows: [], decisionsUnknown: 0 });
  });
});

describe('findHeldEntries', () => {
  const dog = {
    id: 'd1',
    name: 'Scout',
    callName: 'Scout',
    breed: 'Beagle',
    registrations: [],
  } as unknown as Dog;
  function entry(id: string, dogId: string, held: boolean): EntryManagementEntry {
    return {
      id,
      registrationId: `reg-${id}`,
      entryNumber: id,
      showId: 'show-1',
      dogId,
      dogName: dogId,
      ownerName: 'Owner',
      ownerEmail: '',
      handlerName: 'Handler',
      classes: [
        {
          id,
          classId: 'c1',
          name: 'Novice',
          number: '1',
          fee: 25,
          status: 'entered',
          trialId: 't1',
        },
      ],
      totalFee: 25,
      paidAmount: 0,
      entryStatus: EntryStatus.ACCEPTED,
      rawEntryStatus: 'confirmed',
      paymentStatus: PaymentStatus.PENDING,
      submittedAt: new Date(2026, 6, 1),
      lastUpdated: new Date(2026, 6, 1),
      awaitingRegistrationNumber: held,
    };
  }

  it('counts the entries the server holds, rows included', () => {
    const list = findHeldEntries({
      entries: [entry('a', 'd1', true), entry('b', 'd2', false), entry('c', 'd3', true)],
      trials: [{ id: 't1', registry_id: 'AKC' }],
      dogs: [dog],
    });
    expect(list.rows.map(row => row.entry.id)).toEqual(['a', 'c']);
    expect(list.count).toBe(2);
  });

  it('is empty when no entry is held', () => {
    expect(
      findHeldEntries({ entries: [entry('b', 'd2', false)], trials: [{ id: 't1' }], dogs: [] })
    ).toEqual({ count: 0, rows: [] });
  });
});

const cls = (over: Partial<WaitlistSpotClass> = {}): WaitlistSpotClass => ({
  id: 'c1',
  name: 'Container Novice A',
  maxEntries: null,
  seatHoldingCount: 5,
  ...over,
});
const wl = (id: string, over: Partial<WaitlistSpotEntry> = {}): WaitlistSpotEntry => ({
  id,
  classId: 'c1',
  dogId: `dog-${id}`,
  status: 'waiting',
  position: Number(id.replace(/\D/g, '')) || 1,
  ...over,
});
const day = (over: Partial<JudgeDayCapacity> = {}): JudgeDayCapacity => ({
  judgeId: 'j1',
  judgeName: 'Pat Donovan',
  showDate: '2026-11-16',
  capacity: 10,
  confirmedCount: 5,
  waitlistCount: 2,
  mailInReserved: 0,
  availableSpots: 5,
  classIds: ['c1'],
  classNames: ['Container Novice A'],
  ...over,
});

describe('findOpenWaitlistSpots', () => {
  it('opens a spot when both limits have room and names who is next', () => {
    const result = findOpenWaitlistSpots({
      classes: [cls({ maxEntries: 8 })],
      waitlist: [wl('w2'), wl('w1')],
      judgeDays: [day()],
      trialSpotsLeft: null,
    });
    expect(result.count).toBe(1);
    expect(result.rows[0]).toMatchObject({ classId: 'c1', reason: 'open', spotsOpen: 3 });
    expect(result.rows[0]?.nextInLine?.id).toBe('w1');
  });

  it("a class with room whose judge's day is full has no open spot, and says so", () => {
    const result = findOpenWaitlistSpots({
      classes: [cls({ maxEntries: 20 })],
      waitlist: [wl('w1')],
      judgeDays: [day({ confirmedCount: 10, availableSpots: 0 })],
      trialSpotsLeft: null,
    });
    expect(result.count).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.classes[0]?.reason).toBe('judge-day-full');
    expect(result.classes[0]?.explanation).toBe(
      "Container Novice A has room, but Pat Donovan's Monday is full."
    );
  });

  it("a full class with a judge's day that has room is class-full", () => {
    const result = findOpenWaitlistSpots({
      classes: [cls({ maxEntries: 5, seatHoldingCount: 5 })],
      waitlist: [wl('w1')],
      judgeDays: [day()],
      trialSpotsLeft: null,
    });
    expect(result.count).toBe(0);
    expect(result.classes[0]?.reason).toBe('class-full');
  });

  it('one spot with one open offer leaves nothing to offer', () => {
    // The offer's pending-payment entry already holds the seat (6 of 6), so the class is at its limit.
    const result = findOpenWaitlistSpots({
      classes: [cls({ maxEntries: 6, seatHoldingCount: 6 })],
      waitlist: [wl('w1', { status: 'offered' }), wl('w2')],
      judgeDays: [day({ confirmedCount: 6, availableSpots: 4 })],
      trialSpotsLeft: null,
    });
    expect(result.count).toBe(0);
    expect(result.classes[0]?.reason).toBe('offers-cover-spots');
    expect(result.classes[0]?.openOffers).toHaveLength(1);
  });

  it('skips a dog that already has an open offer when naming next in line', () => {
    const result = findOpenWaitlistSpots({
      classes: [cls()],
      waitlist: [
        wl('w1', { status: 'offered', dogId: 'scout' }),
        wl('w2', { dogId: 'scout' }),
        wl('w3', { dogId: 'rex' }),
      ],
      judgeDays: [day()],
      trialSpotsLeft: null,
    });
    expect(result.rows[0]?.nextInLine?.dogId).toBe('rex');
  });

  it('does not claim a spot while the server judge-day answer is unavailable', () => {
    const result = findOpenWaitlistSpots({
      classes: [cls()],
      waitlist: [wl('w1')],
      judgeDays: null,
      trialSpotsLeft: null,
    });
    expect(result.count).toBe(0);
    expect(result.classes[0]?.reason).toBe('limits-unknown');
  });

  it('flags unknown, so a caller never shows a zero for figures that are not loaded', () => {
    const waitlist = [wl('w1')];
    expect(
      findOpenWaitlistSpots({ classes: [cls()], waitlist, judgeDays: null, trialSpotsLeft: null })
        .unknown
    ).toBe(true);
    expect(
      findOpenWaitlistSpots({
        classes: [cls()],
        waitlist,
        judgeDays: [day()],
        trialSpotsLeft: null,
      }).unknown
    ).toBe(false);
    expect(
      findOpenWaitlistSpots({
        classes: [cls({ maxEntries: 5, seatHoldingCount: 5 })],
        waitlist,
        judgeDays: [day()],
        trialSpotsLeft: null,
      }).unknown
    ).toBe(false);
  });

  it('a class full of accepted dogs with an unrelated open offer is class-full', () => {
    // Five accepted dogs fill the limit of 5 on their own; the offer sits over the limit.
    const result = findOpenWaitlistSpots({
      classes: [cls({ maxEntries: 5, seatHoldingCount: 6 })],
      waitlist: [wl('w1', { status: 'offered' }), wl('w2')],
      judgeDays: [day()],
      trialSpotsLeft: null,
    });
    expect(result.classes[0]?.reason).toBe('class-full');
  });

  it("a judge's full day with an unrelated open offer is judge-day-full", () => {
    const result = findOpenWaitlistSpots({
      classes: [cls()],
      waitlist: [wl('w1', { status: 'offered' }), wl('w2')],
      judgeDays: [day({ confirmedCount: 11, availableSpots: -1 })],
      trialSpotsLeft: null,
    });
    expect(result.classes[0]?.reason).toBe('judge-day-full');
  });

  it('a class with no judge-day and no limit is open, and a class with nobody waiting is left out', () => {
    const result = findOpenWaitlistSpots({
      classes: [cls(), cls({ id: 'c2', name: 'Empty' })],
      waitlist: [wl('w1')],
      judgeDays: [],
      trialSpotsLeft: null,
    });
    expect(result.rows.map(row => row.classId)).toEqual(['c1']);
    expect(result.classes.map(state => state.classId)).toEqual(['c1']);
  });
});

describe('findOpenWaitlistSpots when only spots held for mail-ins are left (MYK9-3805)', () => {
  // 10 allowed, 6 entered, 4 held: no online room, room for mailed dogs.
  const heldDay = day({ confirmedCount: 6, mailInReserved: 4, availableSpots: 0 });
  const online = wl('w1', { joinedVia: 'online' });
  const mailed = wl('w2', { joinedVia: 'mail_in' });
  const find = (waitlist: WaitlistSpotEntry[], judgeDay = heldDay) =>
    findOpenWaitlistSpots({
      classes: [cls()],
      waitlist,
      judgeDays: [judgeDay],
      trialSpotsLeft: null,
    }).classes[0]!;

  it('names the first mailed dog, passing over an online dog ahead', () => {
    const state = find([online, mailed, wl('w3', { joinedVia: 'mail_in' })]);
    expect(state).toMatchObject({ reason: 'open', spotsOpen: 4, mailInOnly: true });
    expect(state.nextInLine?.id).toBe('w2');
  });

  it('keeps line order while online room is left', () => {
    const state = find([online, mailed], day({ confirmedCount: 5, availableSpots: 1 }));
    expect(state).toMatchObject({ reason: 'open', spotsOpen: 1, mailInOnly: false });
    expect(state.nextInLine?.id).toBe('w1');
  });

  it('stays full when nobody mailed is waiting', () => {
    expect(find([online])).toMatchObject({ reason: 'judge-day-full', mailInOnly: false });
  });

  it('has no spot for a mailed dog once the day itself is full', () => {
    expect(find([online, mailed], day({ confirmedCount: 10, availableSpots: 0 })).reason).toBe(
      'judge-day-full'
    );
  });

  it('knows when open offers hold the last held spots', () => {
    const offered = wl('w0', { status: 'offered', joinedVia: 'mail_in' });
    const state = find([offered, mailed], day({ confirmedCount: 10, availableSpots: 0 }));
    expect(state.reason).toBe('offers-cover-spots');
  });
});

describe('findOpenWaitlistSpots with a trial limit (MYK9-3672)', () => {
  const spotClass = (id: string, seatHoldingCount: number): WaitlistSpotClass => ({
    id,
    name: id,
    trialId: 't1',
    trialName: 'Saturday Trial 1',
    trialMaxEntries: 10,
    maxEntries: null,
    seatHoldingCount,
  });
  const waiting: WaitlistSpotEntry = {
    id: 'w1',
    classId: 'Interior',
    dogId: 'd1',
    status: 'waiting',
    position: 1,
  };
  const find = (
    elsewhere: number,
    waitlist = [waiting],
    left: ReadonlyMap<string, number> | null = new Map([['t1', Math.max(0, 6 - elsewhere)]])
  ) =>
    findOpenWaitlistSpots({
      classes: [spotClass('Interior', 4), spotClass('Buried', elsewhere)],
      waitlist,
      judgeDays: [],
      trialSpotsLeft: left,
    }).classes[0]!;

  it('offers no spot while the trial is full, naming the trial', () => {
    expect(find(6)).toMatchObject({
      reason: 'trial-full',
      spotsOpen: 0,
      explanation: 'Saturday Trial 1 is full, so Interior cannot take another dog.',
    });
  });

  it('offers only what the trial has left', () => {
    expect(find(5)).toMatchObject({ reason: 'open', spotsOpen: 1 });
  });

  it('knows when an open offer holds the last trial spot', () => {
    const offer = { ...waiting, id: 'w0', dogId: 'd0', status: 'offered', position: 0 };
    expect(find(6, [offer, waiting]).reason).toBe('offers-cover-spots');
  });

  it('counts a spot someone is holding at checkout, which only the server knows', () => {
    expect(find(5, [waiting], new Map([['t1', 0]])).reason).toBe('trial-full');
  });

  it("offers no spot until the trial's figures are read", () => {
    expect(find(5, [waiting], null)).toMatchObject({ reason: 'limits-unknown', spotsOpen: 0 });
  });
});
