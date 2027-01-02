import React from 'react';
import RegistrationsSection from '@/components/dogs/DogDetails/Registrations/RegistrationsSection';
import TitleProgressSection from './TitleProgressSection';
import StatisticsCard from './StatisticsCard';
import { useSubscriptionGate } from '@/hooks/useSubscriptionGate';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getDogDisplayName } from '@/types/dog-types';
import type { DogDetailsTabsProps } from './types';
import NonOwnerDogNote from './NonOwnerDogNote';
import SecretaryVaccinations from './SecretaryVaccinations';
import ActivityTab from './ActivityTab';
import { useDogDetailsNavigation } from './useDogDetailsNavigation';
import { TopLevelSectionNav } from './DogDetailsSectionNav';
import ShowsSection from './ShowsSection';
import TitlesSection from './TitlesSection';
import RecordsSection from './RecordsSection';
import StatisticsSection from './StatisticsSection';
import type { RecordsView } from './dogDetailsSections';

const DogDetailsTabs: React.FC<DogDetailsTabsProps> = ({
  dog,
  role = 'exhibitor',
  canEditRegistrations,
  ownEntry,
  coOwner = false,
  welcomeActions,
}) => {
  const { isPremium, isLoading, canAuthorizePremium } = useSubscriptionGate();
  const { user } = useAuthContext();
  const { state, setSection, setView } = useDogDetailsNavigation();
  const isSecretary = role === 'secretary';
  const dogName = getDogDisplayName(dog);
  // `locked` is the DISPLAY treatment (blur gate on view-only Premium panels)
  // and may use the optimistic legacy value. Anything that unlocks a WRITE
  // takes `canAuthorizePremium` instead: an untrusted entitlement read must not
  // surface create/edit controls the server will reject.
  const locked = !isLoading && !isPremium;

  // The secretary role keeps its narrow surface, Registrations plus read-only
  // vaccinations, not the exhibitor tabs this file otherwise implements.
  if (isSecretary) {
    return (
      <div className="pt-6 space-y-8">
        <NonOwnerDogNote />
        <RegistrationsSection dog={dog} canEdit={canEditRegistrations} />
        <SecretaryVaccinations dogId={dog.id} />
      </div>
    );
  }

  return (
    <>
      <TopLevelSectionNav value={state.section} onValueChange={setSection} />

      {state.section === 'overview' && (
        <div className="pt-4 lg:pt-6">
          <ActivityTab
            dog={dog}
            dogId={dog.id}
            dogName={dogName}
            role={role}
            ownEntry={ownEntry}
            coOwner={coOwner}
            welcomeActions={welcomeActions}
          >
            {isPremium && <StatisticsCard dogId={dog.id} />}
            {isPremium && <TitleProgressSection dogId={dog.id} />}
          </ActivityTab>
        </div>
      )}

      {state.section === 'shows' && (
        <div className="pt-6">
          <ShowsSection
            dogId={dog.id}
            isPremium={canAuthorizePremium}
            viewer={role}
            coOwner={coOwner}
          />
        </div>
      )}

      {state.section === 'titles' && (
        <div className="pt-6">
          <TitlesSection
            dogId={dog.id}
            ownerId={user?.id ?? ''}
            isPremium={canAuthorizePremium}
            locked={locked}
          />
        </div>
      )}

      {state.section === 'statistics' && (
        <div className="pt-6">
          <StatisticsSection dogId={dog.id} isPremium={canAuthorizePremium} locked={locked} />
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
          />
        </div>
      )}
    </>
  );
};

export default DogDetailsTabs;
