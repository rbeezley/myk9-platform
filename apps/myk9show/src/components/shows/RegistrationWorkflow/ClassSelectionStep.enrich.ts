/**
 * The chip state for one dog in one trial: selection, entered, closed, full, and the
 * registration or address blocks. Extracted from ClassSelectionStep so the step's render and
 * "Apply to all trials" (MYK9-3092) read the same verdicts instead of two copies of them.
 */
import type { CartItemWithDetails } from '@/store/cartStore';
import type { ClassSelectionData } from '@/types/show-registration-types';
import type { Dog } from '@/types/dog-types';
import type { ClassAvailability } from '@/hooks/useClassAvailability';
import { resolveConfiguredRegistryId } from '@/features/registries';
import type { ElementGroup, WaitlistPlace } from './ClassSelectionStep.types';
import { isClassSelected } from './ClassSelectionStep.helpers';
import {
  getFullClassChoice,
  LOOKS_FULL_ON_DEVICE,
  type AvailabilityLookup,
} from './ClassSelectionStep.fullChoice';
import { withClassMixConflicts } from './ClassSelectionStep.levelConflict';
import { buildFullChipReason, filledByThisEntryReason } from './ClassSelectionStep.fullReason';
import { getRegistrationPrerequisite } from './registrationPrerequisite';
import { isOwnDog } from '@/features/registration/ownAddressNeeded';
import { getOwnerAddressPrerequisite, prerequisiteLevelFields } from './ownerAddressPrerequisite';

export interface EnrichContext {
  availabilityOf: AvailabilityLookup;
  availabilityClasses: readonly ClassAvailability[];
  availabilityLoading: boolean;
  cartItems: CartItemWithDetails[];
  classSelections: ClassSelectionData[];
  isStaff: boolean;
  isOwnAddress: boolean;
  /** The signed-in person, to tell their dog from a co-owned one (MYK9-3676). */
  selfPersonId: string | null | undefined;
  ownerAddressWarnOnly: boolean;
  secretaryContact: string | null | undefined;
  getExistingEntry: (dogId: string, classId: string) => unknown;
  /** MYK9-3686: a wait-list place or draw request, which holds a class without an entry. */
  isWaitingOrDrawn: (dogId: string, classId: string) => boolean;
  getReEntryBlockReason: (dogId: string, classId: string) => string | null;
  /** MYK9-3889: where the dog stands on this class's wait list. */
  getWaitlistPlace?: ((dogId: string, classId: string) => WaitlistPlace | undefined) | undefined;
  /** MYK9-3726: what stops show staff, a row that still holds the class. */
  getStaffBlockReason?: ((dogId: string, classId: string) => string | null) | undefined;
}

interface EnrichTrial {
  registryId?: string | null | undefined;
  trialType?: string | undefined;
}

export function enrichElementGroups(
  ctx: EnrichContext,
  dogId: string,
  dog: Dog | undefined,
  trial: EnrichTrial,
  groups: readonly ElementGroup[]
): ElementGroup[] {
  // Depends only on the trial, so it is resolved once rather than per level.
  const trialRegistryId = resolveConfiguredRegistryId(trial.registryId);
  const addressPrerequisite = getOwnerAddressPrerequisite({
    owner: dog?.owner,
    registryId: trial.registryId,
    isOwnAddress: ctx.isOwnAddress && isOwnDog(dog?.ownerId, ctx.selfPersonId),
    warnOnly: ctx.ownerAddressWarnOnly,
  });

  const enriched = groups.map(group => ({
    ...group,
    levels: group.levels.map(l => {
      const avail = ctx.availabilityOf(dogId, l.classId);
      const prerequisite = getRegistrationPrerequisite({
        registrations: dog?.registrations,
        registryId: trialRegistryId,
        trialType: trial.trialType,
        className: l.className,
        element: group.element,
        level: l.level,
        managerExemption: ctx.isStaff,
      });
      // Anyone but this show's own staff cannot re-enter a class the dog withdrew from
      // (MYK9-982). `isStaff` is club-scoped, so another club's secretary stays blocked.
      const reEntryBlock = ctx.isStaff
        ? (ctx.getStaffBlockReason?.(dogId, l.classId) ?? null)
        : ctx.getReEntryBlockReason(dogId, l.classId);
      return {
        ...l,
        ...(reEntryBlock !== null && { isClassClosed: true, classClosedReason: reEntryBlock }),
        isSelected: isClassSelected(dogId, l.classId, ctx.cartItems, ctx.classSelections),
        isAlreadyEntered: !!ctx.getExistingEntry(dogId, l.classId),
        waitlistPlace: ctx.getWaitlistPlace?.(dogId, l.classId),
        ...prerequisiteLevelFields(prerequisite, addressPrerequisite),
        fullClassChoice: getFullClassChoice(ctx.classSelections, dogId, l.classId),
        isAvailabilityUnknown:
          (ctx.availabilityLoading && !avail?.countedOnDevice) || avail === undefined,
        ...(avail !== undefined && {
          isFull: avail.isFull,
          waitlistCount: avail.waitlistCount,
          allowsWaitlist: avail.allowsWaitlist,
          // A "Full" badge with no explanation is a dead end; the sentence comes from the
          // server's own payload (MYK9-515).
          // One note above the trial says it for every class (MYK9-3672, TrialFullNote).
          isTrialFull: avail.trialFull,
          isCountedOnDevice: avail.countedOnDevice,
          fullReason: avail.trialFull
            ? null
            : avail.countedOnDevice
              ? avail.isFull
                ? LOOKS_FULL_ON_DEVICE
                : null
              : avail.filledByThisEntry
                ? filledByThisEntryReason(avail.allowsWaitlist)
                : buildFullChipReason({
                    classId: l.classId,
                    availability: ctx.availabilityClasses,
                    secretaryContact: ctx.secretaryContact,
                    forStaff: !ctx.isOwnAddress,
                  }),
        }),
      };
    }),
  }));
  return withClassMixConflicts(trial.registryId, enriched, classId =>
    ctx.isWaitingOrDrawn(dogId, classId)
  );
}
