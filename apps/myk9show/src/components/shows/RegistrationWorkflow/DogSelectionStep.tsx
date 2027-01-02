import React from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { MIN_ENTRY_AGE_MONTHS, getAgeInMonths } from '@/hooks/useEntryEligibility';
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { useCurrentUserPersonId } from '@/hooks/useRoleBasedData';
import { useExistingEntries } from '@/hooks/useExistingEntries';
import {
  getDogDisplayName,
  getDogBreedLabel,
  getDogDistinctRegisteredName,
  Dog,
} from '@/types/dog-types';
import { formatDateMMDDYYYY } from '@/utils/dateFormat';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { SlowLoadingNotice } from '@/components/shows/wizard/components/SlowLoadingNotice';
import { SearchBar } from '@/components/common/SearchBar';
import { Button } from '@/components/ui/button';
import AddRegistrationPanel from '@/components/dogs/DogDetails/Registrations/AddRegistrationPanel';
import { AddDogPanel } from '@/components/panels/edit';
import { useInlineDogRegistration } from './useInlineDogRegistration';
import { resolveRegistrationForShow, type RegistrationForShow } from './dogRegistrationForShow';
import { registryRequiresNumberToEnter } from '@/features/registries';
import { DogIneligibleReason } from './DogIneligibleReason';
import { RegistrationChipsForShow } from './RegistrationChipsForShow';
import '@/styles/myk9-registration-workflow.css';

interface DogSelectionStepProps {
  selectedDogs: string[];
  onSelectionChange: (dogIds: string[]) => void;
  /**
   * The show's sanctioning registry, already resolved through
   * `@/features/registries` by the caller (never a raw column read).
   * Undefined = not known yet; the card then marks nothing and blocks nobody.
   */
  showRegistryId?: string | null | undefined;
  /** `YYYY-MM-DD` show start, handed to Add Dog so its DOB warning judges age on show day. */
  showStartDate?: string | undefined;
  /** The show being entered; recorded on dogs created here (MYK9-1059). */
  createdFromShowId?: string | undefined;
  /** Marks a dog already entered in this show (MYK9-1963). */
  showId?: string | undefined;
}

export const DogSelectionStep: React.FC<DogSelectionStepProps> = ({
  selectedDogs,
  onSelectionChange,
  showRegistryId,
  showStartDate,
  createdFromShowId,
  showId,
}) => {
  const { getEntriesForDog } = useExistingEntries(showId ?? '');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [isAddDogPanelOpen, setIsAddDogPanelOpen] = React.useState(false);
  const { dogs, isLoading, error, refetch } = useDogStoreCompat();
  const {
    registrationDogId,
    openRegistrationEditor,
    closeRegistrationEditor,
    saveRegistrationForm,
  } = useInlineDogRegistration(refetch);
  const { getUserRoles } = useAuthContext();
  const currentUserPersonId = useCurrentUserPersonId();

  // Compute eligible dogs directly from dogs (derived state, no useEffect needed)
  const eligibleDogs = React.useMemo(() => {
    return dogs.filter(dog => {
      // Check if dog is not deleted
      if (dog.deletedAt) return false;

      // Exclude non-active dogs (retired/deceased)
      if (dog.status && dog.status !== 'active') return false;

      // Check if dog has required vaccinations (mock check)
      // In real app, would validate against show requirements
      return true;
    });
  }, [dogs]);

  const query = searchQuery.trim().toLowerCase();
  const visibleDogs = eligibleDogs.filter(dog =>
    getDogDisplayName(dog).toLowerCase().includes(query)
  );

  const handleDogToggle = (dogId: string) => {
    if (selectedDogs.includes(dogId)) {
      onSelectionChange(selectedDogs.filter(id => id !== dogId));
    } else {
      onSelectionChange([...selectedDogs, dogId]);
    }
  };

  const getDogEligibilityStatus = (dog: Dog, forShow: RegistrationForShow) => {
    const issues: string[] = [];
    const warnings: string[] = [];

    if (dog.dateOfBirth && getAgeInMonths(dog.dateOfBirth) < MIN_ENTRY_AGE_MONTHS) {
      issues.push('Too young (must be 6+ months)');
    }

    // INTENT: a missing registration is SAID here, never enforced here. The
    // registry that decides eligibility is per-trial, and `ClassSelectionStep`
    // already refuses the class through `getRegistrationPrerequisite` — which
    // carries the conformation-puppy carve-out the DB trigger honours. A
    // show-wide block at step 1 would both lose that carve-out and strand a dog
    // selected before the registry resolved: once trials hydrated the checkbox
    // went disabled with the dog still in the cart (MYK9-569 review round 1).
    //
    // Registration stays a warning only. `[]` is proof of absence ONLY when the
    // read completed: `mapDatabaseToDog` emits `registrations: []` for a failed
    // read too, so an offline exhibitor must not be told her dogs are
    // unregistered. Suppressed when the registry-specific message below already
    // says the same thing more usefully.
    const registrationsKnownEmpty =
      dog.registrations?.length === 0 && dog.registrationsReadComplete !== false;
    if (
      registrationsKnownEmpty &&
      !forShow.missingRegistration &&
      registryRequiresNumberToEnter(showRegistryId)
    ) {
      warnings.push('No registration on file — verify before submitting');
    }

    return {
      eligible: issues.length === 0,
      issues,
      warnings,
    };
  };

  // MYK9-803 (round 2): a new dog is only auto-selected when the same
  // eligibility rules the list already enforces (age, later registry checks
  // downstream) would let her check its box herself — an ineligible dog still
  // appears, disabled, with the reason shown, never silently added to the cart.
  const handleDogCreated = (newDog: Dog) => {
    const forShow = resolveRegistrationForShow(newDog, showRegistryId);
    if (getDogEligibilityStatus(newDog, forShow).eligible) {
      onSelectionChange([...selectedDogs, newDog.id]);
    }
  };

  const addDogPanel = (
    <AddDogPanel
      showStartDate={showStartDate}
      createdFromShowId={createdFromShowId}
      open={isAddDogPanelOpen}
      onClose={() => setIsAddDogPanelOpen(false)}
      onDogCreated={handleDogCreated}
      defaultRegistryId={showRegistryId}
      userRole={getPrimaryRole(getUserRoles())}
      currentUserPersonId={currentUserPersonId || undefined}
    />
  );

  // The Add Dog panel must hold a STABLE position in a STABLE parent — see the
  // matching INTENT comment on `creationDialogs` in
  // `DogSelectionStepEnhanced.tsx`. `renderBody` below early-returns a
  // different top-level tree per state (loading/error/empty/list); rendering
  // `addDogPanel` inside each of those branches would remount it whenever the
  // branch changes, silently resetting a half-filled form.
  const renderBody = () => {
    if (isLoading) {
      return (
        <div role="status" aria-label="Loading your dogs" className="space-y-4 py-2">
          <SlowLoadingNotice message="Lots of people are entering right now. Your dogs are still loading, so please don't refresh." />
          <div className="space-y-2">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-24 rounded-lg" />
            ))}
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div role="alert" className="space-y-3 py-8 text-center">
          <p>We couldn't load your dogs. Please try again.</p>
          <Button type="button" variant="outline" size="touch" onClick={refetch}>
            Try again
          </Button>
        </div>
      );
    }

    // MYK9-803: "no dogs at all" and "dogs exist but none are eligible" used to
    // share one dead-end branch. A first-time exhibitor with zero dogs had no
    // way out of the wizard — she had to already know "My Dogs" lived
    // elsewhere in the nav, leave the show she was entering, add the dog, and
    // find her way back (2026-09-26 exhibitor walk, E47). Round 1 pointed her
    // at the existing add-dog surface via a `/dogs?add=true` link; the
    // production walk that followed (2026-09-27) found that link only
    // appeared for a zero-dog account, and asked why an account WITH dogs
    // couldn't add one too. Round 2 opens the SAME reusable `AddDogPanel`
    // (still not a second add-dog form) in place, for every account, so
    // nothing here ever leaves the wizard.
    if (dogs.length === 0) {
      return (
        <div className="text-center py-8">
          <p className="text-muted-foreground">You don't have any dogs yet.</p>
          <p className="text-sm text-muted-foreground mt-2">Add a dog to enter this show.</p>
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="mt-4"
            onClick={() => setIsAddDogPanelOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add a dog
          </Button>
        </div>
      );
    }

    if (eligibleDogs.length === 0) {
      return (
        <div className="text-center py-8">
          <p className="text-muted-foreground">No eligible dogs found.</p>
          <p className="text-sm text-muted-foreground mt-2">
            Make sure your dogs are active and have up-to-date information.
          </p>
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="mt-4"
            onClick={() => setIsAddDogPanelOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add a dog
          </Button>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <h3 className="text-lg font-semibold">Choose dogs to enter</h3>

        {/* Search and Add a dog share one row where both fit (MYK9-2990). On a phone the button
            left the search box too narrow for its placeholder, so they stack (MYK9-3871); the
            first dog must still clear the fixed summary bar. */}
        <div className="space-y-1">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search dogs"
              aria-label="Search dogs by call name"
              size="sm"
              className="min-w-0 sm:flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="touch"
              className="shrink-0"
              onClick={() => setIsAddDogPanelOpen(true)}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add a dog
            </Button>
          </div>
          <p role="status" className="text-xs text-muted-foreground">
            {visibleDogs.length === 0
              ? 'No dogs match your search. Try another call name or clear the search.'
              : `${visibleDogs.length} of ${eligibleDogs.length} dogs shown`}
          </p>
        </div>

        <ScrollArea className="h-auto pr-0 md:h-[400px] md:pr-4">
          <div className="space-y-2">
            {visibleDogs.map(dog => {
              const forShow = resolveRegistrationForShow(dog, showRegistryId);
              const { eligible, issues, warnings } = getDogEligibilityStatus(dog, forShow);
              const isSelected = selectedDogs.includes(dog.id);
              const enteredCount = showId ? getEntriesForDog(dog.id).length : 0;
              // Same visibility rule as before this change: the fix affordance rides with
              // the warning, and an already-ineligible dog does not get one.
              const showAddRegistration =
                eligible && (warnings.length > 0 || forShow.missingRegistration);

              return (
                <Card
                  key={dog.id}
                  className={cn(
                    'myk9-dog-card myk9-dog-card--compact cursor-pointer',
                    isSelected && 'selected',
                    !eligible && 'opacity-60'
                  )}
                  onClick={() => eligible && handleDogToggle(dog.id)}
                >
                  <CardContent className="p-0">
                    <div className="flex items-start space-x-3">
                      {/* The 44px floor never sizes the checkbox's painted box: that gave
                      a 44px square around a 16px tick (MYK9-485). The box is 20px on a
                      phone, and its ::after stretches the control's own hit area to
                      44px (MYK9-3871). The whole Card also toggles selection. */}
                      <span className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                        <Checkbox
                          aria-label={`Select ${getDogDisplayName(dog)}`}
                          checked={isSelected}
                          disabled={!eligible}
                          aria-describedby={
                            !eligible && issues.length > 0
                              ? `${dog.id}-ineligible-reason`
                              : undefined
                          }
                          onCheckedChange={() => handleDogToggle(dog.id)}
                          onClick={e => e.stopPropagation()}
                          className="relative h-5 w-5 after:absolute after:-inset-[13px] sm:h-4 sm:w-4 sm:after:-inset-[15px]"
                        />
                      </span>

                      <div className="min-w-0 flex-1">
                        {/* Selection is signalled TWICE, not three times: the
                        checkbox and the card's primary border. The "Selected"
                        badge that used to sit at the end of this row said the
                        same thing a third time, one row-width away from the
                        control that sets it (MYK9-485). */}
                        <div>
                          <Label className="break-words text-base font-medium text-foreground cursor-pointer">
                            {getDogDisplayName(dog)}
                            {getDogDistinctRegisteredName(dog) &&
                              ` "${getDogDistinctRegisteredName(dog)}"`}
                          </Label>
                          <p className="text-sm text-muted-foreground mt-1">
                            {getDogBreedLabel(dog)} • {dog.gender || 'Unknown'}
                            {dog.dateOfBirth
                              ? ` • Born ${formatDateMMDDYYYY(dog.dateOfBirth)}`
                              : ''}
                          </p>
                        </div>

                        <RegistrationChipsForShow forShow={forShow} className="mt-2" />

                        {/* MYK9-1963: the marker above is about her NUMBER, not an
                        entry, so a dog already in this show said nothing of it
                        here. She can still select it to add more classes. */}
                        {enteredCount > 0 && (
                          <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-foreground">
                            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                            Already entered in {enteredCount}{' '}
                            {enteredCount === 1 ? 'class' : 'classes'}
                          </p>
                        )}

                        {forShow.missingRegistrationMessage && (
                          // role="status": the registry resolves after the first
                          // paint, so this appears while she is already reading.
                          <p role="status" className="mt-2 text-xs text-destructive">
                            • {forShow.missingRegistrationMessage}
                          </p>
                        )}

                        {!eligible && issues.length > 0 && (
                          <DogIneligibleReason
                            id={`${dog.id}-ineligible-reason`}
                            issues={issues}
                            dateOfBirth={dog.dateOfBirth}
                            className="mt-2"
                          />
                        )}

                        {eligible && warnings.length > 0 && (
                          <div className="mt-2 space-y-2">
                            {warnings.map((warning, idx) => (
                              <p key={idx} className="text-xs text-warning ">
                                • {warning}
                              </p>
                            ))}
                          </div>
                        )}

                        {showAddRegistration && (
                          <div className="mt-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="touch"
                              onClick={event => {
                                event.stopPropagation();
                                openRegistrationEditor(dog.id);
                              }}
                            >
                              <Plus className="mr-2 h-4 w-4" />
                              Add registration
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </ScrollArea>

        {selectedDogs.length > 0 && (
          <div className="mt-4 p-3 bg-primary/10 rounded-lg">
            <p className="text-sm font-medium">
              {selectedDogs.length} dog{selectedDogs.length > 1 ? 's' : ''} selected
            </p>
          </div>
        )}

        <div className="relative z-[60]">
          <AddRegistrationPanel
            open={registrationDogId !== null}
            onClose={closeRegistrationEditor}
            onSave={saveRegistrationForm}
            announceSaved={false}
            defaultRegistryId={showRegistryId}
            className="md:max-w-2xl lg:max-w-3xl"
            dogName={dogs.find(dog => dog.id === registrationDogId)?.callName}
          />
        </div>
      </div>
    );
  };

  // Stable shape: body swaps at child 0, the Add Dog panel never moves from
  // child 1 (see the INTENT comment on `renderBody` above).
  return (
    <>
      {renderBody()}
      {addDogPanel}
    </>
  );
};
