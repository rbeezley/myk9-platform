import React, { useEffect, useRef, useState } from 'react';
import { Info, Wallet } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { PaymentMethod } from '@/types/show-registration-types';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { NO_ENTRY_FEE_MESSAGE, parseJuniorHandlerFee } from './utils';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { EarlyDiscountNoticeAlert } from './EarlyDiscountNoticeAlert';
import { PaymentMethodSelector } from './PaymentMethodSelector';
import { JuniorHandlerDeclarationControl } from './JuniorHandlerDeclaration';
import { StaffPaymentChoices } from './StaffPaymentChoices';
import { EntryAgreementSection } from './EntryAgreementSection';
import { ClubWaiversSection } from './ClubWaiversSection';
import { StaffSpotsCheckAlert } from './StaffSpotsCheckAlert';
import { FollowClubOption } from '@/features/club-follows/FollowClubOption';
import { ExhibitorNoteField } from '@/features/exhibitor-notes/ExhibitorNoteField';
import { DogAlertSection } from '@/features/dog-alert/DogAlertSection';
import type { PaymentStepProps } from './types';
import { formHoldsBannerLabel } from '@/features/registration/deskFormDue';
import { OwnEntryCrowdingAlert } from './OwnEntryCrowdingAlert';

/**
 * Top-level PaymentStep component that composes the sub-components for
 * registration fee summary, payment method selection, and payment summary.
 */
/** The owner named on the desk's paper-waiver ticks (MYK9-3064): every dog shares one owner. */
function ownerNameOf(
  dogs: readonly { id: string; ownerName?: string | undefined }[],
  dogIds: readonly string[]
): string | undefined {
  return dogs.find(dog => dogIds.includes(dog.id) && dog.ownerName)?.ownerName;
}

export const PaymentStep: React.FC<PaymentStepProps> = ({
  selectedDogs,
  paymentMethod,
  onPaymentMethodChange,
  onPaymentMethodClear,
  onPaymentDetailsChange,
  getPaymentDetails,
  onAgreementChange,
  agreedToEntryAgreement = false,
  clubWaivers,
  followClub,
  staffWorkflow = false,
  formHeldCents = null,
  showId,
  capacityReady = true,
  capacityError,
  capacityUnavailable,
  onRetryAvailability,
  waitlistClassIds = new Set(),
  blockedClassIds = new Set(),
  ownEntryCrowdingNotices = [],
  waitlistOnly = false,
  drawEntry = false,
  paymentResolution,
  juniorDeclaration,
  classSelections = [],
}) => {
  const { dogs } = useDogStoreCompat();
  // Resolved here, from the same hook the wizard's Next gate and the class step
  // use, rather than threaded down as a prop: one rule, one reader, no chance of
  // this step and the gate disagreeing about whether the zone is known.
  const {
    isReady: entryWindowTimezoneReady,
    isUnavailable: entryWindowTimezoneUnavailable,
    timeZone: entryWindowTimeZone,
  } = useEntryWindowTimezone(showId);

  // Resolved by the PAGE and handed down, so the entries panel and these
  // controls can never disagree about how the entry is being paid for. The
  // derivation itself is `getEffectivePaymentMethod` in ./utils.
  const {
    effectivePaymentMethod,
    acceptedMethods,
    cardCheckoutAvailable,
    accountCheckPending,
    cardCheckoutUnavailableReason,
    staffCardAvailable,
    staffCardUnavailableReason,
    noEntryFeeSet,
    isOnBehalf,
    canChargeJuniorFee,
    canUseDeskPaymentActions,
    canRecordDeskPayment,
    show,
  } = paymentResolution;

  const pendingCardSelection = useRef(false);
  const handlePaymentMethodSelect = (method: PaymentMethod) => {
    pendingCardSelection.current = false;
    onPaymentMethodChange(method);
  };

  // The write-back still exists: parent state must come to hold the fallback so
  // submission records what was really agreed. It is now driven by the lifted
  // value rather than by a second, private derivation.
  // MYK9-2931 (agy, PR 5115): a held card pick stands again only where card is offered in THIS
  // wizard; the staff answer is narrower than the club taking cards.
  const cardAvailableHere = staffWorkflow ? staffCardAvailable : cardCheckoutAvailable;
  useEffect(() => {
    if (cardAvailableHere && pendingCardSelection.current) {
      pendingCardSelection.current = false;
      onPaymentMethodChange('credit_card');
      return;
    }

    if (effectivePaymentMethod === paymentMethod) return;
    if (accountCheckPending && paymentMethod === 'credit_card') {
      pendingCardSelection.current = true;
      return;
    }
    if (effectivePaymentMethod) {
      onPaymentMethodChange(effectivePaymentMethod);
    } else {
      onPaymentMethodClear?.();
    }
  }, [
    accountCheckPending,
    cardAvailableHere,
    effectivePaymentMethod,
    onPaymentMethodChange,
    onPaymentMethodClear,
    paymentMethod,
  ]);

  // Agreement state: controlled when onAgreementChange is provided, local otherwise
  const [localAgreed, setLocalAgreed] = useState(false);
  const agreed = onAgreementChange ? agreedToEntryAgreement : localAgreed;
  const handleAgree = onAgreementChange ?? setLocalAgreed;

  // This step totals nothing itself (MYK9-1822): the one total on screen is the
  // entries panel's, from the page's `liveFeeCalculation`, which prices in the
  // show's own timezone and withholds money until that zone is known (MYK9-642).
  // MYK9-2685: a waitlist request takes no fee, so there is no junior fee to declare.
  const juniorFeeOffered =
    juniorDeclaration?.canDeclare && !waitlistOnly ? parseJuniorHandlerFee(show) : null;

  const staffTakesPayment = staffWorkflow && !drawEntry && !waitlistOnly;

  return (
    <div className="space-y-4">
      <div className="mb-4">
        <h3 className="text-lg font-semibold">Payment Information</h3>
        <p className="text-sm text-muted-foreground mt-1">
          {staffWorkflow && drawEntry
            ? 'This show uses a random draw, so this mailed entry goes into the draw and nothing is recorded as paid now. If the dog is drawn in, record the check on the Waitlist tab.'
            : staffWorkflow && waitlistOnly
              ? 'Nothing is due now. Record the payment if a spot opens and the dog is entered.'
              : staffWorkflow
                ? 'Record how the exhibitor paid, or that they will pay at the show.'
                : drawEntry
                  ? 'Nothing is due today. Your requests go into the draw. If you are drawn in you get a payment link, and if a class is full you join the waitlist in the order drawn, while it has room.'
                  : waitlistOnly
                    ? 'Nothing is due today. Check your waitlist request, then join.'
                    : 'Review your fees and select a payment method.'}
        </p>
      </div>

      <EarlyDiscountNoticeAlert
        show={show}
        timeZone={entryWindowTimeZone}
        zoneReady={entryWindowTimezoneReady}
        waitlistOnly={waitlistOnly}
        drawEntry={drawEntry}
      />

      {!entryWindowTimezoneReady && (
        // Two states the user experiences very differently, split the way the
        // capacity alert below already splits them: still reading, and cannot
        // be read. "Loading" about a failed read describes a wait that never
        // ends (MYK9-642 N-F3).
        <Alert role={entryWindowTimezoneUnavailable ? 'alert' : 'status'}>
          <Info className="h-4 w-4" />
          <AlertDescription>
            {entryWindowTimezoneUnavailable
              ? 'We could not load this show\u2019s details, so we cannot work out the entry fee. Check your connection, then restart the app.'
              : "Loading show details before totalling this entry. The entry fee depends on the show's own timezone, so nothing is totalled until it is known."}
          </AlertDescription>
        </Alert>
      )}

      {entryWindowTimezoneReady && !capacityReady && (
        <Alert role={capacityError || capacityUnavailable ? 'alert' : 'status'}>
          <Info className="h-4 w-4" />
          <AlertDescription>
            {/* capacityUnavailable covers the case capacityError misses: a
                paused query reports no error at all. Saying "checking" there
                describes a wait that never ends, and contradicts the blocking
                reason under the Next button. */}
            {capacityError || capacityUnavailable ? (
              <span className="flex flex-wrap items-center gap-2">
                <span>
                  We could not confirm class availability, so we cannot total this entry yet.
                </span>
                {onRetryAvailability && (
                  <Button
                    type="button"
                    variant="outline"
                    size="touch"
                    onClick={onRetryAvailability}
                  >
                    Try again
                  </Button>
                )}
              </span>
            ) : (
              'Checking class availability before confirming what is payable.'
            )}
          </AlertDescription>
        </Alert>
      )}

      {capacityReady && ownEntryCrowdingNotices.length > 0 && (
        <OwnEntryCrowdingAlert notices={ownEntryCrowdingNotices} />
      )}

      {capacityReady &&
        (waitlistClassIds.size > 0 || ownEntryCrowdingNotices.some(notice => !notice.blocked)) && (
          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>
              Good news: joining a waitlist is free. You&rsquo;re never charged just for joining, so
              the waitlist classes in your selection cost nothing today. If a spot opens,
              we&rsquo;ll let you know, and you pay only if you decide to claim it.
            </AlertDescription>
          </Alert>
        )}

      {/* All-waitlist too: Submit is held while a waitlist choice cannot be confirmed. */}
      {staffWorkflow && !drawEntry && showId && <StaffSpotsCheckAlert showId={showId} />}

      {/* MYK9-1931: zero is never a price. A class with no entry fee set cannot be paid
          online, so card is withdrawn and the exhibitor is told why. */}
      {noEntryFeeSet && (
        <Alert role="alert" variant="destructive">
          <Info className="h-4 w-4" />
          <AlertDescription>{NO_ENTRY_FEE_MESSAGE}</AlertDescription>
        </Alert>
      )}

      {capacityReady && blockedClassIds.size > 0 && (
        <Alert role="alert" variant="destructive">
          <Info className="h-4 w-4" />
          <AlertDescription>
            A selected class is full and does not accept a waitlist. Remove it from your selection
            to continue.
          </AlertDescription>
        </Alert>
      )}

      {/* MYK9-2149 (inform only): the form already holds money. Said, never acted on: no
          choice is made or cleared by it, and anything taken is recorded in full. */}
      {staffTakesPayment && formHeldCents !== null && (
        <Alert role="status">
          <Wallet className="h-4 w-4" />
          <AlertDescription>{formHoldsBannerLabel(formHeldCents)}</AlertDescription>
        </Alert>
      )}

      {/* MYK9-2020: a secretary keying in someone's entry gets one set of
          choices in her words (paid / not paid yet / free); the exhibitor's own
          list below is unchanged. */}
      {/* MYK9-3072: a mailed draw entry records no payment until it is drawn in. */}
      {staffTakesPayment ? (
        <StaffPaymentChoices
          paymentMethod={effectivePaymentMethod}
          onPaymentMethodChange={handlePaymentMethodSelect}
          onPaymentDetailsChange={onPaymentDetailsChange}
          getInitialDetails={getPaymentDetails}
          acceptedMethods={acceptedMethods}
          juniorFee={canChargeJuniorFee ? parseJuniorHandlerFee(show) : null}
          allowFreeEntry={canUseDeskPaymentActions}
          allowDeskPayment={canRecordDeskPayment}
          show={show}
          formHeldCents={formHeldCents}
          allowCardPayment={staffCardAvailable}
          /* The unpriced class already has its own alert above. */
          cardUnavailableReason={noEntryFeeSet ? undefined : staffCardUnavailableReason}
        />
      ) : waitlistOnly ? null : (
        <PaymentMethodSelector
          paymentMethod={effectivePaymentMethod}
          hostingClubName={show?.clubName}
          onPaymentMethodChange={handlePaymentMethodSelect}
          onPaymentDetailsChange={onPaymentDetailsChange}
          getInitialDetails={getPaymentDetails}
          acceptedMethods={acceptedMethods}
          allowCardCheckout={cardCheckoutAvailable}
          cardCheckoutUnavailableReason={cardCheckoutUnavailableReason}
          juniorFee={canChargeJuniorFee ? parseJuniorHandlerFee(show) : null}
          allowFreeEntry={canUseDeskPaymentActions}
          allowDeskPayment={canRecordDeskPayment}
          show={show}
        />
      )}

      {/* MYK9-879: card checkout only. Fee-bearing, so it waits for the resolved
          zone: the tier it is cheaper than is not known until then. */}
      {entryWindowTimezoneReady && juniorDeclaration && juniorFeeOffered !== null && (
        <JuniorHandlerDeclarationControl
          fee={juniorFeeOffered}
          dogs={selectedDogs.flatMap(dogId => dogs.filter(dog => dog.id === dogId))}
          declaration={juniorDeclaration}
          organization={show?.organization}
        />
      )}

      <DogAlertSection classSelections={classSelections} />

      {/* Entry Agreement */}
      {show?.organization && (
        <EntryAgreementSection
          organization={show.organization}
          agreed={agreed}
          onAgree={handleAgree}
          isOnBehalf={isOnBehalf}
        />
      )}

      {clubWaivers && (
        <ClubWaiversSection
          clubWaivers={clubWaivers}
          dogNames={clubWaivers.dogIds.flatMap(dogId =>
            dogs.filter(dog => dog.id === dogId).map(dog => dog.callName || dog.name || '')
          )}
          hostingClubName={show?.clubName}
          ownerName={ownerNameOf(dogs, clubWaivers.dogIds)}
        />
      )}

      {followClub && <FollowClubOption follow={followClub} clubName={show?.clubName} />}

      {/* MYK9-3095: her own entry only; saved on submit, before anything is filed or paid. */}
      {!staffWorkflow && showId && <ExhibitorNoteField showId={showId} />}
    </div>
  );
};
