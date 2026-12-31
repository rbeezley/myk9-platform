import { describe, it, expect } from 'vitest';
import {
  CART_OPEN_FAILED_REASON,
  FULL_CHOICE_PAYMENT_REASON,
  FULL_CHOICE_REASON,
  CLASS_COPY_BUSY_REASON,
  handlerClashIsBlocking,
  PAYMENT_METHOD_SETTLING_REASON,
  proceedBlockedReason,
  SIGNED_FORM_UNTICKED_REASON,
  type ProceedGatingContext,
} from './proceedGating';

function ctx(overrides: Partial<ProceedGatingContext>): ProceedGatingContext {
  return {
    stepId: 'confirmation',
    selectedDogsCount: 1,
    ownerSelectionOk: true,
    hasSelectedClasses: true,
    entryCount: 1,
    unassignedHandlerCount: 0,
    unansweredHandlerClashCount: 0,
    cartOpenFailed: false,
    totalFees: 25,
    hasPaymentMethod: true,
    needsAgreement: false,
    agreedToEntryAgreement: false,
    capacityReady: true,
    entryWindowTimezoneReady: true,
    entryWindowTimezoneUnavailable: false,
    blockedClassCount: 0,
    capacityUnavailable: false,
    agreementUnavailable: false,
    agreementMissing: false,
    agreementLoadingNow: false,
    ...overrides,
  };
}

describe('proceedBlockedReason', () => {
  describe('dog-selection', () => {
    it('blocks with no dogs selected', () => {
      expect(proceedBlockedReason(ctx({ stepId: 'dog-selection', selectedDogsCount: 0 }))).toBe(
        'Select at least one dog to continue.'
      );
    });

    it('blocks on owner mismatch', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'dog-selection', selectedDogsCount: 2, ownerSelectionOk: false })
        )
      ).toMatch(/same owner/);
    });

    it('proceeds with dogs sharing one owner', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'dog-selection', selectedDogsCount: 2, ownerSelectionOk: true })
        )
      ).toBeNull();
    });
  });

  describe('class-selection', () => {
    it('waits for the choice on a full class (MYK9-3666)', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'class-selection', fullChoiceUnanswered: true }))
      ).toBe(FULL_CHOICE_REASON);
    });

    it('blocks while a same-class handler question is unanswered (MYK9-2021)', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'class-selection', unansweredHandlerClashCount: 1 }))
      ).toBe('Choose who handles the second dog, or Decide at the show, to continue.');
    });

    it('names both dogs and the class when the question is known (MYK9-3176)', () => {
      expect(
        proceedBlockedReason(
          ctx({
            stepId: 'class-selection',
            unansweredHandlerClashCount: 2,
            handlerClashQuestion: 'Pip and Moo are both in Interior Novice. Who handles Moo?',
          })
        )
      ).toBe(
        'Pip and Moo are both in Interior Novice. Who handles Moo? Answer it below. (2 questions to answer)'
      );
    });

    it('only offers the jump when the handler question is the reason shown (MYK9-3176)', () => {
      const base = {
        stepId: 'class-selection',
        hasSelectedClasses: true,
        unansweredHandlerClashCount: 1,
      };
      expect(handlerClashIsBlocking(ctx(base))).toBe(true);
      expect(handlerClashIsBlocking(ctx({ ...base, classCopyBusy: true }))).toBe(false);
      expect(handlerClashIsBlocking(ctx({ ...base, cartOpenFailed: true }))).toBe(false);
      expect(handlerClashIsBlocking(ctx({ ...base, hasSelectedClasses: false }))).toBe(false);
      expect(handlerClashIsBlocking(ctx({ ...base, stepId: 'payment' }))).toBe(false);
    });

    it('proceeds once every same-class handler question is answered', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'class-selection', unansweredHandlerClashCount: 0 }))
      ).toBeNull();
    });

    it('holds Next while a class copy is still writing (MYK9-3092)', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'class-selection', hasSelectedClasses: true, classCopyBusy: true })
        )
      ).toBe(CLASS_COPY_BUSY_REASON);
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'class-selection', hasSelectedClasses: true, classCopyBusy: false })
        )
      ).toBeNull();
    });

    it('points at Try again, not at a class pick, when the cart failed to open', () => {
      const reason = proceedBlockedReason(
        ctx({ stepId: 'class-selection', hasSelectedClasses: false, cartOpenFailed: true })
      );
      expect(reason).toBe(CART_OPEN_FAILED_REASON);
      expect(reason).toContain('Try again');
      expect(reason).not.toContain('Pick a class');
    });

    it('goes back to normal guidance once the cart opens', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'class-selection', hasSelectedClasses: false, cartOpenFailed: false })
        )
      ).toBe('Pick a class to continue.');
    });

    it('blocks with no classes selected', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'class-selection', hasSelectedClasses: false }))
      ).toBe('Pick a class to continue.');
    });

    it('blocks when a handler is missing', () => {
      expect(
        proceedBlockedReason(
          ctx({
            stepId: 'class-selection',
            unassignedHandlerCount: 2,
          })
        )
      ).toBe('Assign a handler to each entry to continue (2 remaining).');
    });

    it('uses singular copy for one unassigned handler', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'class-selection', unassignedHandlerCount: 1 }))
      ).toBe('Assign a handler to the remaining entry to continue.');
    });
  });

  describe('payment with no classes (MYK9-1289)', () => {
    it('blocks Submit when the entry has zero classes, even with everything else ready', () => {
      expect(proceedBlockedReason(ctx({ stepId: 'payment', entryCount: 0 }))).toBe(
        'No classes left. Go back to Classes to pick one.'
      );
    });
  });

  describe('payment', () => {
    // MYK9-642 L-F1. The day-of-show fee tier is decided in the show's own
    // timezone, read asynchronously from the trial store. Until that read
    // finishes the rule answers with the America/New_York fallback, so there is
    // no total worth agreeing to — and the wizard can mount straight onto this
    // step with a Submit button (useWizardDraftRehydration). This blocks FIRST,
    // ahead of every other payment gate, because none of them can be decided
    // from a total that may be a tier out.
    it('blocks before anything else while the show timezone is still loading', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'payment', entryWindowTimezoneReady: false }))
      ).toBe('Loading show details. Please wait, then try again.');
    });

    it('says the read FAILED rather than asking for more patience', () => {
      // The same split `capacityUnavailable` makes two branches below, for the
      // same reason: on the offline desk path "please wait" about a failed read
      // is the difference between "a moment" and "this device cannot take
      // entries until you reload", on show day (N-F3).
      const reason = proceedBlockedReason(
        ctx({
          stepId: 'payment',
          entryWindowTimezoneReady: false,
          entryWindowTimezoneUnavailable: true,
        })
      );
      expect(reason).toMatch(/could not load/i);
      expect(reason).toMatch(/restart the app/i);
      expect(reason).not.toMatch(/please wait/i);
    });

    it('outranks the availability gate, so the user is told the nearer reason', () => {
      expect(
        proceedBlockedReason(
          ctx({
            stepId: 'payment',
            entryWindowTimezoneReady: false,
            capacityReady: false,
            capacityUnavailable: true,
          })
        )
      ).toBe('Loading show details. Please wait, then try again.');
    });

    it('stops blocking once the timezone resolves', () => {
      expect(proceedBlockedReason(ctx({ stepId: 'payment', entryWindowTimezoneReady: true }))).toBe(
        null
      );
    });

    // Offline the availability query pauses: isLoading false, error null, no
    // data. "Please wait, then try again" describes a wait that never ends.
    it('names an unreadable availability check instead of asking the user to wait', () => {
      const reason = proceedBlockedReason(
        ctx({ stepId: 'payment', capacityReady: false, capacityUnavailable: true })
      );
      expect(reason).toMatch(/could not confirm/i);
      expect(reason).toMatch(/connection/i);
      expect(reason).not.toMatch(/please wait/i);
    });

    it('still says "checking" while availability is genuinely loading', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'payment', capacityReady: false, capacityUnavailable: false })
        )
      ).toBe('Checking class availability. Please wait, then try again.');
    });

    it('blocks when fees are due and no method is chosen', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'payment', totalFees: 25, hasPaymentMethod: false }))
      ).toBe('Choose a payment method to continue.');
    });

    // MYK9-3291: a card pick still waiting on the club's card check is not yet what gets filed.
    it('waits while a card pick is still being checked, and only when fees are due', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'payment', totalFees: 25, paymentMethodSettling: true }))
      ).toBe(PAYMENT_METHOD_SETTLING_REASON);
      expect(
        proceedBlockedReason(ctx({ stepId: 'payment', totalFees: 0, paymentMethodSettling: true }))
      ).toBeNull();
    });

    it('blocks while recovered class availability is unresolved', () => {
      expect(proceedBlockedReason(ctx({ stepId: 'payment', capacityReady: false }))).toBe(
        'Checking class availability. Please wait, then try again.'
      );
    });

    it('blocks a full class that does not accept a waitlist', () => {
      expect(proceedBlockedReason(ctx({ stepId: 'payment', blockedClassCount: 1 }))).toBe(
        'Remove the full class that does not accept a waitlist to continue.'
      );
    });

    it('skips payment method for $0 totals', () => {
      expect(
        proceedBlockedReason(ctx({ stepId: 'payment', totalFees: 0, hasPaymentMethod: false }))
      ).toBeNull();
    });

    // The agreement is a legal gate and is never waived. But when it cannot be
    // loaded the checkbox is not rendered, so demanding that the user tick it
    // names a control that is not on screen — a dead end with no exit.
    it('names an unloadable agreement instead of demanding a checkbox that is not rendered', () => {
      const reason = proceedBlockedReason(
        ctx({ stepId: 'payment', needsAgreement: true, agreementUnavailable: true })
      );
      expect(reason).toMatch(/could not load the entry agreement/i);
      expect(reason).toMatch(/use Try again/i);
      expect(reason).not.toMatch(/please review and agree/i);
    });

    it('still blocks when the agreement loaded but is unticked', () => {
      expect(
        proceedBlockedReason(
          ctx({
            stepId: 'payment',
            needsAgreement: true,
            agreementUnavailable: false,
            agreedToEntryAgreement: false,
          })
        )
      ).toMatch(/please review and agree/i);
    });

    it('says the agreement is loading rather than asking for a checkbox that is still a skeleton', () => {
      const reason = proceedBlockedReason(
        ctx({ stepId: 'payment', needsAgreement: true, agreementLoadingNow: true })
      );
      expect(reason).toMatch(/loading the entry agreement/i);
      expect(reason).not.toMatch(/please review and agree/i);
    });

    it('blocks an unloadable agreement even when the box was somehow ticked', () => {
      // not.toBeNull() alone would pass against the unfixed code through the
      // `needsAgreement && !agreed` branch. Ticking the box removes that branch,
      // so only the unavailable arm can produce a block here.
      const reason = proceedBlockedReason(
        ctx({
          stepId: 'payment',
          needsAgreement: true,
          agreementUnavailable: true,
          agreedToEntryAgreement: true,
        })
      );
      expect(reason).toMatch(/could not load the entry agreement/i);
    });

    it('blocks until the entry agreement is accepted', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'payment', needsAgreement: true, agreedToEntryAgreement: false })
        )
      ).toMatch(/entry agreement/);
    });

    it('proceeds with method chosen and agreement accepted', () => {
      expect(
        proceedBlockedReason(
          ctx({ stepId: 'payment', needsAgreement: true, agreedToEntryAgreement: true })
        )
      ).toBeNull();
    });
  });

  it('confirmation always proceeds', () => {
    expect(proceedBlockedReason(ctx({ stepId: 'confirmation' }))).toBeNull();
  });

  it('unknown steps stay blocked (parity with the old default:false)', () => {
    expect(proceedBlockedReason(ctx({ stepId: 'mystery-step' }))).not.toBeNull();
  });
});

describe('club waivers on Payment (MYK9-3064)', () => {
  it('blocks with the waiver reason once everything else is answered', () => {
    expect(
      proceedBlockedReason(
        ctx({
          stepId: 'payment',
          waiversBlockedReason: 'Read and accept each club waiver to continue.',
        })
      )
    ).toBe('Read and accept each club waiver to continue.');
  });

  it('the entry agreement is asked first', () => {
    expect(
      proceedBlockedReason(
        ctx({
          stepId: 'payment',
          needsAgreement: true,
          agreedToEntryAgreement: false,
          waiversBlockedReason: 'Read and accept each club waiver to continue.',
        })
      )
    ).toBe('Please review and agree to the entry agreement to continue.');
  });

  it('tells a secretary to check the signed form and tick (MYK9-3844)', () => {
    expect(
      proceedBlockedReason(
        ctx({
          stepId: 'payment',
          needsAgreement: true,
          agreedToEntryAgreement: false,
          agreementOnBehalf: true,
        })
      )
    ).toBe(SIGNED_FORM_UNTICKED_REASON);
  });

  it('no waiver reason, no block', () => {
    expect(proceedBlockedReason(ctx({ stepId: 'payment', waiversBlockedReason: null }))).toBeNull();
  });
});

describe('proceedBlockedReason: asked again on Payment (MYK9-3666)', () => {
  const payment = (overrides: Partial<ProceedGatingContext>) =>
    proceedBlockedReason(ctx({ stepId: 'payment', ...overrides }));

  it('sends her back to Classes for a class that filled or opened', () => {
    expect(payment({ fullChoiceUnanswered: true })).toBe(FULL_CHOICE_PAYMENT_REASON);
  });

  it('waits while the classes are being checked', () => {
    expect(payment({ checkingClasses: true, fullChoiceUnanswered: true })).toBe(
      'Checking class availability. Please wait, then try again.'
    );
  });

  it('says why a payment cannot be taken without the server, once one is picked', () => {
    expect(payment({ needsServerReason: 'Not yet.' })).toBe('Not yet.');
    expect(payment({ needsServerReason: 'Not yet.', hasPaymentMethod: false })).toBe(
      'Choose a payment method to continue.'
    );
    expect(payment({ needsServerReason: null })).toBeNull();
  });
});
