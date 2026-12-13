import React from 'react';
import { CompactRecordList } from '@/components/layout/CompactRecordList';
import type { Dog } from '@/types/dog-types';
import { getDogDisplayName } from '@/types/dog-types';
import { BrowseCardAvatar } from '@/components/common/BrowseCard';
import { DogStatusBadge, hasStatusBadge } from '@/components/dogs/common/DogStatusBadge';
import { getDogIdentityLine } from './dogCardFacts';

interface DogsCompactListProps {
  dogs: Dog[];
  /** The dog open in the detail pane, if any. */
  selectedId: string | undefined;
  /** False on an own-dogs-only roster, where an owner line only repeats the viewer's name. */
  showOwner?: boolean;
  /** The list's filters as a query string (`filtersQueryString`), kept on every row's link. */
  filterQuery?: string;
}

const displayName = (dog: Dog) => dog.callName || dog.name;

/** The left pane of the Dogs master-detail layout (see `CompactRecordList`). */
export const DogsCompactList: React.FC<DogsCompactListProps> = ({
  dogs,
  selectedId,
  showOwner = true,
  filterQuery = '',
}) => (
  <CompactRecordList
    items={dogs}
    selectedId={selectedId}
    label="Dogs"
    getId={dog => dog.id}
    getHref={dog => `/dogs/${dog.id}${filterQuery}`}
    getName={displayName}
    identityRows
    renderRow={dog => ({
      title: displayName(dog),
      subtitle: getDogIdentityLine(dog, { showOwner, includeAge: false }),
      leading: (
        <BrowseCardAvatar
          src={dog.imageUrl}
          fallback={(getDogDisplayName(dog) || '?').charAt(0).toUpperCase()}
          alt=""
          size="sm"
        />
      ),
      titleAdornment: hasStatusBadge(dog.status) ? (
        <DogStatusBadge status={dog.status} />
      ) : undefined,
    })}
  />
);
