import { describe, expect, it } from 'vitest';
import { isPreEntryOnlyLateEntry } from '../preEntryOnlyLateEntry';
import {
  getShowEntryFee,
  showTakesDayOfEntryNow,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { proceedBlockedReason } from '@/pages/RegistrationWizardPage/proceedGating';
import type { ProceedGatingContext } from '@/pages/RegistrationWizardPage/proceedGating';

// Noon UTC on the day after entries close; the show runs a week later.
const AFTER_CLOSE = new Date('2026-09-11T12:00:00Z');
const show = {
  preEntryFee: '30',
  dayOfShowFee: '35',
  startDate: '2026-09-17T00:00:00+00:00',
  entryCloseDate: '2026-09-10T00:00:00+00:00',
  entryWindowTimezone: 'UTC',
};

describe('isPreEntryOnlyLateEntry (MYK9-2644)', () => {
  it('is true only for a no-day-of show after entries closed', () => {
    const off = { acceptsDayOfEntries: false, entryCloseDate: show.entryCloseDate };
    expect(isPreEntryOnlyLateEntry(off, 'UTC', AFTER_CLOSE)).toBe(true);
    // Entries still open (the close date itself): an ordinary pre-entry, nothing to confirm.
    expect(isPreEntryOnlyLateEntry(off, 'UTC', new Date('2026-09-10T12:00:00Z'))).toBe(false);
    expect(isPreEntryOnlyLateEntry({ ...off, acceptsDayOfEntries: true }, 'UTC', AFTER_CLOSE)).toBe(
      false
    );
    expect(
      isPreEntryOnlyLateEntry({ entryCloseDate: show.entryCloseDate }, 'UTC', AFTER_CLOSE)
    ).toBe(false);
    expect(isPreEntryOnlyLateEntry({ acceptsDayOfEntries: false }, 'UTC', AFTER_CLOSE)).toBe(false);
    expect(isPreEntryOnlyLateEntry(undefined, 'UTC', AFTER_CLOSE)).toBe(false);
  });
});

describe('the confirmation follows the same rule as pricing (MYK9-2644)', () => {
  it('asks on show day when the show has no close date, as pricing treats it as day-of', () => {
    const noClose = { acceptsDayOfEntries: false, startDate: '2026-09-17T00:00:00+00:00' };
    expect(isPreEntryOnlyLateEntry(noClose, 'UTC', new Date('2026-09-17T12:00:00Z'))).toBe(true);
    expect(isPreEntryOnlyLateEntry(noClose, 'UTC', new Date('2026-09-16T12:00:00Z'))).toBe(false);
  });
});

describe('a late entry on a show that takes no day-of entries is priced as a pre-entry (MYK9-2644)', () => {
  // The fixture's close date is long past, so the shared date rule says day-of at any real clock.
  it('quotes the pre-entry fee after close, where the same show with the switch on quotes day-of', () => {
    expect(showTakesDayOfEntryNow({ ...show, acceptsDayOfEntries: true })).toBe(true);
    expect(getShowEntryFee({ ...show, acceptsDayOfEntries: true }, undefined)).toBe(35);
    expect(showTakesDayOfEntryNow({ ...show, acceptsDayOfEntries: false })).toBe(false);
    expect(getShowEntryFee({ ...show, acceptsDayOfEntries: false }, undefined)).toBe(30);
  });

  it('keeps an explicit day-of flag authoritative (an entry recorded before the switch was turned off)', () => {
    expect(getShowEntryFee({ ...show, acceptsDayOfEntries: false }, undefined, true)).toBe(35);
  });
});

const readyPayment: ProceedGatingContext = {
  stepId: 'payment',
  selectedDogsCount: 1,
  ownerSelectionOk: true,
  hasSelectedClasses: true,
  entryCount: 1,
  unansweredHandlerClashCount: 0,
  unassignedHandlerCount: 0,
  totalFees: 30,
  hasPaymentMethod: true,
  needsAgreement: false,
  agreementUnavailable: false,
  agreementLoadingNow: false,
  agreedToEntryAgreement: false,
  preEntryOnlyUnconfirmed: false,
  capacityReady: true,
  entryWindowTimezoneReady: true,
  entryWindowTimezoneUnavailable: false,
  blockedClassCount: 0,
  capacityUnavailable: false,
};

describe('the payment step waits for the desk to confirm the pre-entry (MYK9-2644)', () => {
  it('blocks Next until confirmed, then lets it through', () => {
    expect(proceedBlockedReason({ ...readyPayment, preEntryOnlyUnconfirmed: true })).toContain(
      'takes no day-of entries'
    );
    expect(proceedBlockedReason(readyPayment)).toBeNull();
  });
});
