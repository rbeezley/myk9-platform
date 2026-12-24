import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Trial } from '@/components/trials/types/trial.types';
import type { Show } from '@/types/show-types';
import { buildLandingData } from '../landingData';

const show = {
  id: 'show-259',
  name: 'Autumn Nosework Classic',
  organization: 'AKC',
  clubName: 'Prairie Dog Club',
  maxTotalEntries: 75,
  location: '100 Trial Way',
  startDate: '2026-10-10',
  endDate: '2026-10-11',
  entryOpenDate: '2026-08-01',
  entryCloseDate: '2026-09-20',
  preEntryFee: '25',
  dayOfShowFee: '35',
  acceptsDayOfEntries: true,
  experienceIsPublished: true,
  experiencePublishedContent: {
    style: 'heritage',
    generatedAt: '2026-08-29T12:00:00.000Z',
    narratives: { showHours: '7–5', trialInformation: 'Two days of scent work.' },
    supplemental: {
      vetClinic: null,
      accommodations: [{ name: 'Trial Inn', address: '1 Main St', phone: '555-0100' }],
      coverImageUrl: null,
      hospitalityNotes: 'Coffee opens at seven.',
      awardsDescription: 'Rosettes are presented after each trial.',
      additionalNotes: 'Dogs must remain leashed outside the search area.',
    },
    outputs: { premiumUrl: null },
  },
} as Show;

const trials = [
  {
    id: 'trial-2',
    showId: show.id,
    name: 'Trial 2',
    trialNumber: 'Trial 2',
    trialDate: '2026-10-11',
    judge: 'Alex Judge',
    registryId: 'AKC',
  },
  {
    id: 'trial-1',
    showId: show.id,
    name: 'Trial 1',
    trialNumber: 'Trial 1',
    trialDate: '2026-10-10',
    judge: 'Alex Judge',
    registryId: 'AKC',
    confirmationDate: '2026-09-25',
  },
] as unknown as Trial[];

describe('buildLandingData', () => {
  it('asks no judge of a trial whose every class is cancelled (MYK9-3493)', () => {
    const data = buildLandingData(
      {
        ...show,
        trials: [
          { id: 'trial-1', classes: [{ id: 'a' }] },
          { id: 'trial-2', classes: [], allClassesCancelled: true },
        ],
      } as unknown as Show,
      null,
      trials,
      null,
      [{ personId: 'p1', firstName: 'Pat', lastName: 'Donovan', trialId: null, classId: 'a' }]
    );

    expect(data.judgesComplete).toBe(true);
    expect(data.judgedTrials).toBe('1 trial');
    expect([...(data.trialJudgeLines?.keys() ?? [])]).toEqual(['trial-1']);
  });

  it('derives the shared factual contract once for every landing style', () => {
    const data = buildLandingData(show, trials[1], trials, 12);

    expect(data).toMatchObject({
      clubName: 'Prairie Dog Club',
      showName: 'Autumn Nosework Classic',
      venueAddress: '100 Trial Way',
      entryCount: 12,
      entryLimit: 75,
      awardsDescription: 'Rosettes are presented after each trial.',
      houseRulesNotes: 'Dogs must remain leashed outside the search area.',
      hospitalityNotes: 'Coffee opens at seven.',
      entryWizardUrl: '/shows/show-259/register',
    });
    expect(data.trials.map(trial => trial.id)).toEqual(['trial-1', 'trial-2']);
    expect(data.judges).toEqual([
      expect.objectContaining({ name: 'Alex Judge', trials: ['Trial 1', 'Trial 2'] }),
    ]);
    expect(data.journeySteps.map(step => step.label)).toEqual([
      'Entries open',
      'Entries close',
      'Confirmations sent',
      'Trial begins',
      'Trial concludes',
    ]);
  });

  it('carries the listed secretary and whether the show has happened (MYK9-1288)', () => {
    const secretary = { name: 'Pat Secretary', email: 'pat@example.com' };
    const past = buildLandingData(show, trials[1], trials, 12, [], 'ready', secretary);
    expect(past).toMatchObject({
      secretaryName: 'Pat Secretary',
      secretaryEmail: 'pat@example.com',
      rosterIsFinal: true,
    });

    const upcoming = buildLandingData(
      { ...show, startDate: '2999-10-10', endDate: '2999-10-11' } as Show,
      trials[1],
      trials,
      12
    );
    expect(upcoming.secretaryKnownNone).toBe(false);
    expect(
      buildLandingData(show, trials[1], trials, 12, [], 'ready', null).secretaryKnownNone
    ).toBe(true);
    expect(upcoming).toMatchObject({
      secretaryName: null,
      secretaryEmail: null,
      rosterIsFinal: false,
    });
  });

  it('distinguishes a successful empty count from an unavailable count', () => {
    expect(buildLandingData(show, trials[1], trials, 0).entryCount).toBe(0);
    expect(buildLandingData(show, trials[1], trials, null).entryCount).toBeNull();
  });

  // MYK9-282: the previous comparator was parseInt(trialNumber) - parseInt(...).
  // trials.trial_number is TEXT and every real row is non-numeric ("Friday Trial 1"),
  // so both sides were NaN, the comparator returned NaN for every pair, and the sort
  // silently did nothing — trials rendered in fetch order. Nothing asserted order, so
  // nothing failed.
  it('orders trials by label, numerically, even when the label is not a number', () => {
    const textTrials = [
      { ...trials[0], id: 't-10', trialNumber: 'Friday Trial 10' },
      { ...trials[1], id: 't-2', trialNumber: 'Friday Trial 2' },
    ] as unknown as typeof trials;

    const data = buildLandingData(show, textTrials[0], textTrials, 12);

    // "Trial 2" before "Trial 10" — lexicographic ordering would invert these.
    expect(data.trials.map(t => t.trialNumber)).toEqual(['Friday Trial 2', 'Friday Trial 10']);
  });

  it('still orders a purely numeric fixture, proving the sort runs at all', () => {
    // The fixture is deliberately supplied out of order (trial-2 first).
    const data = buildLandingData(show, trials[1], trials, 12);
    expect(data.trials.map(t => t.id)).toEqual(['trial-1', 'trial-2']);
  });

  // Codex caught this on review: sorting by label alone reorders a multi-day show.
  // Real staging data — Heartland has "Saturday Trial" on Aug 1 and
  // "ASCA-ScentDetection" on Aug 2 — and alphabetically ASCA leads, which would put
  // day two ahead of day one on a public page.
  it('keeps trials chronological when labels sort against the calendar', () => {
    const multiDay = [
      { ...trials[0], id: 'asca', trialNumber: 'ASCA-ScentDetection', trialDate: '2026-08-02' },
      { ...trials[1], id: 'sat', trialNumber: 'Saturday Trial', trialDate: '2026-08-01' },
    ] as unknown as typeof trials;

    const data = buildLandingData(show, multiDay[1], multiDay, 12);

    expect(data.trials.map(t => t.id)).toEqual(['sat', 'asca']);
  });

  it('orders same-day trials by label, numerically', () => {
    const sameDay = [
      { ...trials[0], id: 't-10', trialNumber: 'Trial 10', trialDate: '2026-08-01' },
      { ...trials[1], id: 't-2', trialNumber: 'Trial 2', trialDate: '2026-08-01' },
    ] as unknown as typeof trials;

    const data = buildLandingData(show, sameDay[0], sameDay, 12);

    expect(data.trials.map(t => t.id)).toEqual(['t-2', 't-10']);
  });

  it('sorts undated trials last rather than first', () => {
    const withUndated = [
      { ...trials[0], id: 'undated', trialNumber: 'TBD', trialDate: null },
      { ...trials[1], id: 'dated', trialNumber: 'Saturday Trial', trialDate: '2026-08-01' },
    ] as unknown as typeof trials;

    const data = buildLandingData(show, withUndated[1], withUndated, 12);

    expect(data.trials.map(t => t.id)).toEqual(['dated', 'undated']);
  });

  // Codex P2 on MYK9-704: trial names are not unique, so de-duplicating a
  // judge's assignments by label hid one of two same-named trials.
  describe('judge assignments', () => {
    const judgeTrial = (id: string, name: string, trialDate: string) =>
      ({
        id,
        showId: show.id,
        name,
        trialNumber: name,
        trialDate,
        judge: 'Alex Judge',
        registryId: 'AKC',
      }) as unknown as Trial;

    it('keeps two same-named trials on different dates, disambiguated by date', () => {
      const sameName = [
        judgeTrial('t-sat', 'Trial 1', '2026-10-31'),
        judgeTrial('t-sun', 'Trial 1', '2026-11-01'),
      ];
      const data = buildLandingData(show, sameName[0], sameName, 12);

      expect(data.judges).toHaveLength(1);
      expect(data.judges[0]?.trials).toEqual(['Trial 1 (Sat, Oct 31)', 'Trial 1 (Sun, Nov 1)']);
    });

    // INTENT (Richard, 2026-09-24): same name AND same day is a data-entry
    // error with no public discriminator. Both trials stay listed, labelled
    // identically: never collapsed, never given a synthetic suffix.
    it('lists two distinct same-name, same-day trials twice with identical labels', () => {
      const sameDay = [
        judgeTrial('t-a', 'Trial 1', '2026-10-31'),
        judgeTrial('t-b', 'Trial 1', '2026-10-31'),
      ];
      const data = buildLandingData(show, sameDay[0], sameDay, 12);

      expect(data.judges[0]?.trials).toEqual(['Trial 1 (Sat, Oct 31)', 'Trial 1 (Sat, Oct 31)']);
    });

    it('lists a trial once when the judge is assigned to the same trial ID twice', () => {
      const duplicated = [
        judgeTrial('t-1', 'Trial 1', '2026-10-31'),
        judgeTrial('t-1', 'Trial 1', '2026-10-31'),
      ];
      const data = buildLandingData(show, duplicated[0], duplicated, 12);

      expect(data.judges[0]?.trials).toEqual(['Trial 1']);
    });

    it('keeps plain labels when the judge sits differently named trials', () => {
      const distinct = [
        judgeTrial('t-am', 'Saturday T 1', '2026-10-31'),
        judgeTrial('t-pm', 'Saturday T 2', '2026-10-31'),
      ];
      const data = buildLandingData(show, distinct[0], distinct, 12);

      expect(data.judges[0]?.trials).toEqual(['Saturday T 1', 'Saturday T 2']);
    });
  });

  // MYK9-985: Trial.judge is never assigned, so judges come from confirmed assignments.
  describe('confirmed judge assignments', () => {
    const plainTrial = (id: string, trialNumber: string, trialDate: string) =>
      ({ id, showId: show.id, trialNumber, trialDate, registryId: 'AKC' }) as unknown as Trial;
    const t1 = plainTrial('t-1', 'Trial 1', '2026-10-31');
    const t2 = plainTrial('t-2', 'Trial 2', '2026-11-01');
    const pat = { personId: 'p-pat', firstName: 'Pat', lastName: 'Donovan', classId: null };

    it('lists a judge once across trials, with every trial they sit', () => {
      const data = buildLandingData(show, t1, [t1, t2], 0, [
        { ...pat, trialId: 't-2' },
        { ...pat, trialId: 't-1' },
        { ...pat, trialId: 't-1' },
        { personId: 'p-sam', firstName: 'Sam', lastName: 'Lee', trialId: 't-2', classId: null },
      ]);

      expect(data.judges.map(judge => judge.name)).toEqual(['Pat Donovan', 'Sam Lee']);
      expect(data.judges[0]?.trials).toEqual(['Trial 1', 'Trial 2']);
      expect(data.judges[0]?.trialNumbers).toEqual(['Trial 1', 'Trial 2']);
    });

    it('resolves a class-level assignment (null trial_id) to the trial holding the class', () => {
      const withClasses = {
        ...show,
        trials: [
          { id: 't-1', classes: [{ id: 'c-1' }] },
          { id: 't-2', classes: [{ id: 'c-2' }] },
        ],
      } as unknown as Show;
      const data = buildLandingData(withClasses, t1, [t1, t2], 0, [
        { ...pat, trialId: null, classId: 'c-2' },
      ]);

      expect(data.judges[0]?.trials).toEqual(['Trial 2']);
      expect(data.judges[0]?.trialNumbers).toEqual(['Trial 2']);
    });

    it("puts a judge's city and state on the landing judge, and null when they have no city (MYK9-2067)", () => {
      const data = buildLandingData(show, t1, [t1, t2], 0, [
        { ...pat, trialId: 't-1', city: 'Springfield', state: 'IL' },
        {
          personId: 'p-sam',
          firstName: 'Sam',
          lastName: 'Lee',
          trialId: 't-2',
          classId: null,
          city: null,
          state: 'TX',
        },
        {
          personId: 'p-kim',
          firstName: 'Kim',
          lastName: 'Ode',
          trialId: 't-2',
          classId: null,
          city: 'Austin',
          state: null,
        },
      ]);

      expect(data.judges.map(judge => judge.city)).toEqual(['Springfield, IL', null, 'Austin']);
    });

    it('has no judges when there are no assignments', () => {
      expect(buildLandingData(show, t1, [t1, t2], 0).judges).toEqual([]);
    });
  });
});

// MYK9-3179: once the early-entry discount has ended the landing must not still advertise the
// lower price as the one to pay; browse and the wizard already charge the higher one.
describe('buildLandingData fees after the early-entry discount', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const discounted = { ...show, earlyDiscountEndsOn: '2026-09-01' } as Show;

  it('keeps the usual labels while the discount runs', () => {
    vi.useFakeTimers({ now: new Date('2026-08-20T17:00:00Z') });
    expect(buildLandingData(discounted, trials[1], trials, 12).fees).toEqual([
      { label: 'Entry fee', amount: '$25.00' },
      { label: 'Day-of entry', amount: '$35.00' },
    ]);
  });

  it('says the early price ended and names the regular price once it has', () => {
    vi.useFakeTimers({ now: new Date('2026-09-05T17:00:00Z') });
    expect(buildLandingData(discounted, trials[1], trials, 12).fees).toEqual([
      { label: 'Early entry (ended)', amount: '$25.00' },
      { label: 'Regular entry', amount: '$35.00' },
    ]);
  });

  it("reads the discount's last day in the show's zone, not a default one", () => {
    // 9:30 PM Pacific on the last day: still the early price there, already the next day in
    // Eastern time. The trials carry no zone, so only the show's own entry-window zone knows.
    vi.useFakeTimers({ now: new Date('2026-09-02T04:30:00Z') });
    const pacific = { ...discounted, entryWindowTimeZone: 'America/Los_Angeles' } as Show;
    const zoneless = trials.map(trial => ({ ...trial, timezone: undefined })) as Trial[];
    expect(buildLandingData(pacific, zoneless[1], zoneless, 12).fees[0]?.label).toBe('Entry fee');
  });
});

// MYK9-3416: a stored day-of fee on a pre-entry-only show is not a price anyone can pay.
describe('buildLandingData day-of fee on a pre-entry-only show', () => {
  it.each([false, undefined])(
    'lists no day-of price when acceptsDayOfEntries is %s',
    acceptsDayOfEntries => {
      const preEntryOnly = { ...show, acceptsDayOfEntries } as Show;
      expect(buildLandingData(preEntryOnly, trials[1], trials, 12).fees).toEqual([
        { label: 'Entry fee', amount: '$25.00' },
      ]);
    }
  );
});
