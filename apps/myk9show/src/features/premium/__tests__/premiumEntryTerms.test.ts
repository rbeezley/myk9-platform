import { describe, it, expect } from 'vitest';
import {
  premiumClassChangeText,
  premiumDayOfEntryText,
  premiumTrialClassFeeText,
  premiumTrialWaitlistText,
  premiumDrawPeriodText,
  premiumWaitlistRuleText,
} from '../premiumEntryTerms';
import { makeClassComparator } from '../pdf/bodies/classOrder';

const comparator = makeClassComparator('AKC');
const cls = (element: string, extra: Record<string, unknown> = {}) => ({
  element,
  level: 'Novice',
  section: null,
  ...extra,
});

describe('premiumTrialWaitlistText (MYK9-2231)', () => {
  it('a class setting of its own wins over the show, trial by trial', () => {
    const saturday = { classes: [cls('Containers', { allowWaitlist: true }), cls('Buried')] };
    const sunday = { classes: [cls('Containers'), cls('Buried', { allowWaitlist: false })] };
    // Show waitlist off: only the class that opted in.
    expect(premiumTrialWaitlistText(saturday, { allowWaitlist: false }, comparator)).toBe(
      'Classes taking a waitlist: Containers Novice. The waitlist has no size limit and closes when entries close.'
    );
    expect(premiumTrialWaitlistText(sunday, { allowWaitlist: false }, comparator)).toBe(
      'No waitlist is offered.'
    );
    // Show waitlist on: every class but the one that opted out.
    expect(premiumTrialWaitlistText(saturday, { allowWaitlist: true }, comparator)).toBe(
      'Classes taking a waitlist: Buried Novice, Containers Novice. The waitlist has no size limit and closes when entries close.'
    );
    expect(premiumTrialWaitlistText(sunday, { allowWaitlist: true }, comparator)).toBe(
      'Classes taking a waitlist: Containers Novice. The waitlist has no size limit and closes when entries close.'
    );
  });

  it('says no waitlist when the show allows them but every class opted out (MYK9-3059)', () => {
    expect(
      premiumTrialWaitlistText(
        { classes: [cls('Buried', { allowWaitlist: false })] },
        { allowWaitlist: true },
        comparator
      )
    ).toBe('No waitlist is offered.');
  });

  it('prints nothing when nothing says waitlist (an older premium)', () => {
    expect(premiumTrialWaitlistText({ classes: [cls('Buried')] }, {}, comparator)).toBeNull();
  });

  it('makes no promise about how a spot is offered', () => {
    const text = premiumTrialWaitlistText(
      { classes: [cls('Buried')] },
      { allowWaitlist: true },
      comparator
    );
    expect(text).not.toMatch(/offer|automatic|refund/i);
  });
});

describe('premiumWaitlistRuleText (MYK9-3059, AKC Scent Work Ch. 3 s.20)', () => {
  it('states the size and the closing day and time as set', () => {
    expect(
      premiumWaitlistRuleText({
        waitlistLimit: 12,
        waitlistCloseDate: '2027-03-01T00:00:00+00:00',
        waitlistCloseTime: '17:00:00',
        entryWindowTimeZone: 'America/Chicago',
      })
    ).toBe(
      'The waitlist holds up to 12 entries and closes Monday, March 1, 2027, 5:00 PM Central.'
    );
  });

  it('prints the earlier moment when the waitlist time is after entries close', () => {
    expect(
      premiumWaitlistRuleText({
        waitlistLimit: 12,
        waitlistCloseDate: '2027-03-05T00:00:00+00:00',
        waitlistCloseTime: '17:00:00',
        entryCloseDate: '2027-03-01T00:00:00+00:00',
        entryCloseTime: '12:00:00',
        entryWindowTimeZone: 'America/Chicago',
      })
    ).toContain('March 1, 2027, 12:00 PM');
  });

  it('says so when there is no size limit or no separate closing time', () => {
    expect(premiumWaitlistRuleText({})).toBe(
      'The waitlist has no size limit and closes when entries close.'
    );
    expect(premiumWaitlistRuleText({ waitlistLimit: 1 })).toBe(
      'The waitlist holds up to 1 entry and closes when entries close.'
    );
  });

  it('rides on the line that names the classes taking a waitlist', () => {
    const text = premiumTrialWaitlistText(
      { classes: [cls('Buried')] },
      { allowWaitlist: true, waitlistLimit: 5 },
      comparator
    );
    expect(text).toBe(
      'Classes taking a waitlist: Buried Novice. The waitlist holds up to 5 entries and closes when entries close.'
    );
  });
});

describe('premiumTrialClassFeeText (MYK9-2231)', () => {
  it('prints the pre-entry fee of a class unlike the show fee', () => {
    const trial = { classes: [cls('Containers', { entryFee: 17.5 }), cls('Buried')] };
    expect(premiumTrialClassFeeText(trial, { preEntryFee: 25 }, comparator)).toBe(
      'Class fees (pre-entry): Containers Novice $17.50.'
    );
  });

  it('prints nothing for a class fee equal to the show pre-entry fee, zero or null', () => {
    const trial = {
      classes: [
        cls('Containers', { entryFee: 25 }),
        cls('Buried', { entryFee: 0 }),
        cls('Interior', { entryFee: null }),
      ],
    };
    expect(premiumTrialClassFeeText(trial, { preEntryFee: 25 }, comparator)).toBeNull();
  });

  it('prints a repeated class and fee once', () => {
    const trial = {
      classes: [cls('Containers', { entryFee: 20 }), cls('Containers', { entryFee: 20 })],
    };
    expect(premiumTrialClassFeeText(trial, { preEntryFee: 25 }, comparator)).toBe(
      'Class fees (pre-entry): Containers Novice $20.'
    );
  });

  it('labels a name-only class by its name', () => {
    const trial = {
      classes: [{ element: '', level: '', section: null, name: 'Detective', entryFee: 30 }],
    };
    expect(premiumTrialClassFeeText(trial, { preEntryFee: 25 }, comparator)).toBe(
      'Class fees (pre-entry): Detective $30.'
    );
  });

  // Owner decision on MYK9-2231: day-of pricing stays with the show's fee table.
  it('never prints a day-of price, even when the show has a day-of fee', () => {
    const trial = { classes: [cls('Containers', { entryFee: 20 })] };
    const show = { preEntryFee: 25, dayOfFee: 30 };
    expect(premiumTrialClassFeeText(trial, show, comparator)).not.toMatch(/day|surcharge|\$5/i);
  });
});

describe('premiumClassChangeText (MYK9-2231)', () => {
  it('uses the owner wording for both states', () => {
    expect(premiumClassChangeText({ allowClassChangesAfterClose: true })).toBe(
      "Class changes, including move-ups, may be requested after entries close. Each request needs the trial secretary's approval."
    );
    expect(premiumClassChangeText({ allowClassChangesAfterClose: false })).toBe(
      'Class changes cannot be requested after entries close.'
    );
  });

  it('prints nothing on a premium generated before the column', () => {
    expect(premiumClassChangeText({})).toBeNull();
    expect(premiumClassChangeText({ allowClassChangesAfterClose: null })).toBeNull();
  });
});

describe('premiumDayOfEntryText (MYK9-3065)', () => {
  const closes = 'Saturday, March 6, 2027, 8:00 AM Central';

  it('says the show is pre-entry only when day-of entries are off', () => {
    expect(premiumDayOfEntryText({ acceptsDayOfEntries: false }, closes)).toBe(
      'Pre-entry only. No entries are taken on the day of the trial.'
    );
  });

  it('states the day-of close when they are on', () => {
    expect(premiumDayOfEntryText({ acceptsDayOfEntries: true }, closes)).toBe(
      'Day-of-trial entries are accepted. Entries close Saturday, March 6, 2027, 8:00 AM Central, on the day of the trial.'
    );
    expect(premiumDayOfEntryText({ acceptsDayOfEntries: true }, null)).toBe(
      'Day-of-trial entries are accepted.'
    );
  });

  it('states when the early-entry discount ends, only while they are on (MYK9-3085)', () => {
    expect(
      premiumDayOfEntryText({ acceptsDayOfEntries: true }, closes, 'Saturday, February 20, 2027')
    ).toBe(
      'Day-of-trial entries are accepted. Entries close Saturday, March 6, 2027, 8:00 AM Central, on the day of the trial. The early-entry discount ends Saturday, February 20, 2027.'
    );
    expect(
      premiumDayOfEntryText({ acceptsDayOfEntries: false }, closes, 'Saturday, February 20, 2027')
    ).toBe('Pre-entry only. No entries are taken on the day of the trial.');
  });

  it('prints nothing on a premium generated before the setting', () => {
    expect(premiumDayOfEntryText({}, closes)).toBeNull();
    expect(premiumDayOfEntryText({ acceptsDayOfEntries: null }, closes)).toBeNull();
  });
});

describe('premiumDrawPeriodText (MYK9-3091, AKC Scent Work s.26)', () => {
  const show = {
    entryMethod: 'random_draw' as const,
    entryCloseDate: '2027-03-01T00:00:00+00:00',
    entryCloseTime: '17:00:00',
    entryWindowTimeZone: 'America/Chicago',
  };

  it('states the draw period end, the draw after it, and first received until entries close', () => {
    expect(
      premiumDrawPeriodText({
        ...show,
        drawCloseDate: '2027-02-15T00:00:00+00:00',
        drawCloseTime: '17:00:00',
      })
    ).toBe(
      'Entries are taken by random draw. The draw period ends Monday, February 15, 2027, 5:00 PM Central: entries received by then go into the draw, which is held after that. Entries received after the draw are taken in the order received until entries close.'
    );
  });

  it('prints the end the draw recorded once it has run, whatever the entry window became (Codex PR 5303)', () => {
    const drawOnly =
      'Entries are taken by random draw. The draw period ends Monday, February 15, 2027, 5:00 PM Central: entries received by then go into the draw, which is held after that.';
    const ran = { ...show, drawRan: true, drawCloseDate: '2027-02-15', drawCloseTime: '17:00' };
    // Entries still close later: the first-received sentence follows.
    expect(premiumDrawPeriodText(ran)).toBe(
      `${drawOnly} Entries received after the draw are taken in the order received until entries close.`
    );
    // Entries now open after the recorded end: the draw still used that end.
    expect(premiumDrawPeriodText({ ...ran, entryOpenDate: '2027-02-20' })).toBe(
      `${drawOnly} Entries received after the draw are taken in the order received until entries close.`
    );
    // No entry window is left after the draw period: no promise of later entries (round 6).
    expect(premiumDrawPeriodText({ ...ran, entryCloseDate: '2027-02-10' })).toBe(drawOnly);
    expect(
      premiumDrawPeriodText({ ...ran, entryCloseDate: '2027-02-15', entryCloseTime: '17:00' })
    ).toBe(drawOnly);
  });

  it('states when and where the draw is held, whatever of it is stated (MYK9-3071)', () => {
    const base =
      'Entries are taken by random draw. The draw period ends when entries close: entries received by then go into the draw, which is held after that.';
    expect(
      premiumDrawPeriodText({
        ...show,
        drawHeldOn: '2027-03-02',
        drawHeldTime: '19:00:00',
        drawHeldPlace: ' Club house ',
      })
    ).toBe(`${base} The draw is held Tuesday, March 2, 2027, 7:00 PM Central, at Club house.`);
    expect(premiumDrawPeriodText({ ...show, drawHeldOn: '2027-03-02' })).toBe(
      `${base} The draw is held Tuesday, March 2, 2027.`
    );
    expect(premiumDrawPeriodText({ ...show, drawHeldPlace: 'Club house' })).toBe(
      `${base} The draw is held at Club house.`
    );
    expect(premiumDrawPeriodText({ ...show, drawHeldPlace: '   ' })).toBe(base);
  });

  it('puts the draw held sentence before the first-received sentence', () => {
    expect(
      premiumDrawPeriodText({
        ...show,
        drawCloseDate: '2027-02-15',
        drawCloseTime: '17:00',
        drawHeldOn: '2027-02-16',
        drawHeldPlace: 'Club house',
      })
    ).toMatch(
      /held after that\. The draw is held Tuesday, February 16, 2027, at Club house\. Entries received after the draw/
    );
  });

  it('says the draw period ends with entries when it has no end of its own, or a later one', () => {
    const withEntries =
      'Entries are taken by random draw. The draw period ends when entries close: entries received by then go into the draw, which is held after that.';
    expect(premiumDrawPeriodText(show)).toBe(withEntries);
    expect(
      premiumDrawPeriodText({ ...show, drawCloseDate: '2027-03-05', drawCloseTime: '17:00' })
    ).toBe(withEntries);
    expect(
      premiumDrawPeriodText({ ...show, drawCloseDate: '2027-03-01', drawCloseTime: '17:00' })
    ).toBe(withEntries);
  });

  it('ignores a draw period end at or before entries open, as the server does', () => {
    expect(
      premiumDrawPeriodText({
        ...show,
        entryOpenDate: '2027-02-20',
        entryOpenTime: '08:00',
        drawCloseDate: '2027-02-15',
        drawCloseTime: '17:00',
      })
    ).toMatch(/The draw period ends when entries close/);
  });

  it('prints nothing on a first-received show or a premium generated before the setting', () => {
    expect(premiumDrawPeriodText({ ...show, entryMethod: 'first_received' })).toBeNull();
    expect(premiumDrawPeriodText({ entryCloseDate: show.entryCloseDate })).toBeNull();
  });
});
