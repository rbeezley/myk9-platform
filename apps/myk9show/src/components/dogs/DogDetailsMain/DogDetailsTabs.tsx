import React, { Suspense } from 'react';
import RegistrationsSection from '@/components/dogs/DogDetails/Registrations/RegistrationsSection';
import TitleProgressSection from './TitleProgressSection';
import { TabContentSkeleton } from './Skeletons';
import { useSubscriptionGate } from '@/hooks/useSubscriptionGate';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getDogDisplayName } from '@/types/dog-types';
import type { DogDetailsTabsProps } from './types';
import NonOwnerDogNote from './NonOwnerDogNote';
import ActivityTab from './ActivityTab';
import { useDogDetailsNavigation } from './useDogDetailsNavigation';
import { TopLevelSectionNav } from './DogDetailsSectionNav';
import CareerSection from './CareerSection';
import RecordsSection from './RecordsSection';
import type { CareerView, RecordsView } from './dogDetailsSections';

const DogDetailsTabs: React.FC<DogDetailsTabsProps> = ({
  dog,
  role = 'exhibitor',
  canEditRegistrations,
}) => {
  const { isPremium, isLoading, canAuthorizePremium, isWriteAccessPending } = useSubscriptionGate();
  const { user } = useAuthContext();
  const { state, setSection, setView } = useDogDetailsNavigation();
  const isSecretary = role === 'secretary';
  const dogName = getDogDisplayName(dog);
  // `locked` is the DISPLAY treatment (blur gate on view-only Premium panels)
  // and may use the optimistic legacy value. Anything that unlocks a WRITE
  // takes `canAuthorizePremium` instead: an untrusted entitlement read must not
  // surface create/edit controls the server will reject.
  const locked = !isLoading && !isPremium;

  // The secretary role keeps its existing narrow surface — Registrations
  // plus a vaccinations-only Health Records view — not the exhibitor
  // Overview/Career/Records hierarchy this file otherwise implements.
  if (isSecretary) {
    return (
      <div className="pt-6 space-y-8">
        <NonOwnerDogNote />
        <RegistrationsSection dog={dog} canEdit={canEditRegistrations} />
        <section>
          <h2 className="text-base font-semibold mb-3">Health Records</h2>
          <Suspense fallback={<TabContentSkeleton />}>
            <RecordsSection
              dogId={dog.id}
              view="health"
              isPremium={isPremium}
              canWrite={canAuthorizePremium}
              vaccinationsOnly
              // The narrow surface is a non-owner, non-site-admin viewer. The live
              // vaccinations INSERT/UPDATE/DELETE policies admit only the dog's
              // owner/co-owner or a platform admin, so this view never writes.
              readOnly
            />
          </Suspense>
        </section>
      </div>
    );
  }

  return (
    <>
      <TopLevelSectionNav value={state.section} onValueChange={setSection} />

      {state.section === 'overview' && (
        <div className="pt-4 lg:pt-6 space-y-8">
          <section>
            <h2 className="text-base font-semibold mb-3">Activity</h2>
            <ActivityTab dogId={dog.id} dogName={dogName} role={role} />
          </section>
          {isPremium && <TitleProgressSection dogId={dog.id} />}
        </div>
      )}

      {state.section === 'career' && (
        <div className="pt-6">
          <CareerSection
            dogId={dog.id}
            ownerId={user?.id ?? ''}
            view={(state.view as CareerView) ?? 'competitions'}
            onViewChange={setView}
            isPremium={canAuthorizePremium}
            locked={locked}
            viewer={role}
          />
        </div>
      )}

      {state.section === 'records' && (
        <div className="pt-6">
          <RecordsSection
            dogId={dog.id}
            view={(state.view as RecordsView) ?? 'health'}
            onViewChange={setView}
            isPremium={isPremium}
            canWrite={canAuthorizePremium}
            writePending={isWriteAccessPending}
          />
        </div>
      )}
    </>
  );
};

export default DogDetailsTabs;
