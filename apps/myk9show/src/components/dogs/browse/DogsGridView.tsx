import React from 'react';
import { getDogDisplayName, type Dog } from '@/types/dog-types';
import { BrowseCard, BrowseCardAvatar } from '@/components/common/BrowseCard';
import { getDogIdentityLine } from './dogCardFacts';
import { DogStatusBadge, hasStatusBadge } from '@/components/dogs/common/DogStatusBadge';
import { DogRegistryList } from '@/components/dogs/common/DogRegistryList';
import { buildDogCardRegistryModel } from '@/components/dogs/common/dogRegistryModel';

interface DogsGridViewProps {
  dogs: Dog[];
  /**
   * Whether the owner line earns its space on this surface. False on the
   * exhibitor-only roster, where every dog belongs to the viewer and the line
   * can only ever repeat their own name back at them (MYK9-219).
   */
  showOwner?: boolean;
}

export const DogsGridView: React.FC<DogsGridViewProps> = ({ dogs, showOwner = true }) => {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      {dogs.map(dog => {
        const displayName = dog.callName || dog.name;
        const registry = buildDogCardRegistryModel(dog.registrations);
        // One breed when every registry agrees; when they differ the registry list below carries
        // each registry's own breed (see dogRegistryModel).
        const identityLine = getDogIdentityLine(dog, {
          showOwner,
          breedText: registry.breedVaries ? 'Breed varies by registry' : undefined,
        });

        return (
          <BrowseCard
            key={dog.id}
            href={`/dogs/${dog.id}`}
            name={displayName}
            avatar={
              <BrowseCardAvatar
                src={dog.imageUrl}
                fallback={(getDogDisplayName(dog) || '?').charAt(0).toUpperCase()}
                alt={displayName}
                size="lg"
              />
            }
            chevron
            badges={hasStatusBadge(dog.status) ? <DogStatusBadge status={dog.status} /> : undefined}
            footer={registry.rows.length > 0 ? <DogRegistryList registry={registry} /> : undefined}
          >
            {identityLine && <p className="m-0 text-sm text-muted-foreground">{identityLine}</p>}
          </BrowseCard>
        );
      })}
    </div>
  );
};

export default DogsGridView;
