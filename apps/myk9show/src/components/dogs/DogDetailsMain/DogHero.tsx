/**
 * DogHero — the dog's identity in the shared DetailHero (MYK9-930, audit H9):
 * large portrait, call name as the page's h1, registered name, sex and status
 * badges, and Enter a show.
 *
 * The status badge is also the control that changes it. Breed, born, the registry
 * table and the owner stay in DogIdentityRail.
 */

import React from 'react';
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Camera, PawPrint, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DetailHero } from '@/components/common/DetailHero';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn, getInitials } from '@/lib/utils';
import { badgeVariants } from '@/utils/badgeVariants';
import { getDogDisplayName, getDogRegisteredName, type Dog } from '@/types/dog-types';
import { DOG_STATUS_BADGES, getDogSexBadge } from '@/components/dogs/common/dogStatusBadges';
import { formatDisplayDate, isInactiveDog } from './utils';
import { useDogSectionHref } from './useDogDetailsNavigation';

interface DogHeroProps {
  dog: Dog;
  /**
   * The camera button and the status badge's button each write the dog. Both are absent
   * when the viewer may not edit it (`useCanEditDog`): the photo and the status still
   * show, as display rather than controls.
   */
  onPhotoDialogOpen?: (() => void) | undefined;
  onStatusDialogOpen?: (() => void) | undefined;
  /** Where "Enter a show" goes; absent for a viewer who does not enter this dog. */
  enterShowHref?: string | undefined;
  /** Recorded titles and career numbers, under the actions. */
  career?: ReactNode;
  /** Route-entry focus target (task 3.8): the page's main heading. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

const DogHero: React.FC<DogHeroProps> = ({
  dog,
  onPhotoDialogOpen,
  onStatusDialogOpen,
  enterShowHref,
  career,
  headingRef,
}) => {
  const showsHref = useDogSectionHref('shows');
  const registeredName = getDogRegisteredName(dog);
  const sexBadge = getDogSexBadge(dog.sex);
  const statusBadge = DOG_STATUS_BADGES[dog.status || 'active'];
  const deceasedSuffix =
    dog.status === 'deceased' && dog.deceasedDate
      ? ` — ${formatDisplayDate(dog.deceasedDate)}`
      : '';

  const photo = (
    <div className="dog-photo relative w-full">
      <Avatar key={dog.imageUrl ?? 'none'} className="dog-avatar h-full w-full shadow-lg">
        {dog.imageUrl && (
          <AvatarImage
            src={dog.imageUrl}
            alt={`${dog.callName}'s photo`}
            className="object-cover"
          />
        )}
        <AvatarFallback className="absolute inset-0 rounded-none bg-muted">
          <PawPrint className="dog-photo-paw absolute" strokeWidth={0.75} aria-hidden="true" />
          <span className="relative text-7xl font-semibold text-primary">
            {getInitials(dog.callName)}
          </span>
        </AvatarFallback>
      </Avatar>
      {onPhotoDialogOpen && (
        <button
          type="button"
          onClick={onPhotoDialogOpen}
          aria-label="Edit dog photo"
          className="absolute right-3 bottom-3 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Camera className="h-5 w-5" />
        </button>
      )}
    </div>
  );

  return (
    <DetailHero
      className="dog-hero"
      bodyClassName="dog-hero-body"
      cover={photo}
      coverClassName="dog-hero-cover"
      name={getDogDisplayName(dog)}
      headingLevel={1}
      headingRef={headingRef}
      headingClassName="text-4xl"
      subtitle={
        registeredName ? (
          <span className="block break-words dog-registered-name font-semibold text-foreground">
            {registeredName}
          </span>
        ) : undefined
      }
      headerActions={
        <>
          {sexBadge && (
            <Badge variant="secondary" className={sexBadge.className}>
              {sexBadge.label}
            </Badge>
          )}
          {statusBadge && !onStatusDialogOpen && (
            <Badge variant="secondary" className={statusBadge.className}>
              {statusBadge.label}
              {deceasedSuffix}
            </Badge>
          )}
          {statusBadge && onStatusDialogOpen && (
            /* The badge announces the lifecycle state, so it is also the control
               that changes it. The header Actions menu's "Change status" opens the
               same dialog. */
            <button
              type="button"
              onClick={onStatusDialogOpen}
              aria-haspopup="dialog"
              title="Change status"
              className={cn(
                badgeVariants({ variant: 'secondary' }),
                statusBadge.className,
                // `badgeVariants`' base ring is on `:focus`, written for a <div>
                // that can never match it. Live on a real <button>, that would
                // leave a ring behind after a mouse click.
                'min-h-11 min-w-11 cursor-pointer hover:brightness-110 focus:ring-0',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
              )}
            >
              {statusBadge.label}
              {deceasedSuffix}
              <Pencil className="ml-1 h-3 w-3" aria-hidden="true" />
              <span className="sr-only"> — change status</span>
            </button>
          )}
          {enterShowHref && (
            <div className="mt-2 w-full">
              {isInactiveDog(dog) ? (
                <Button asChild className="dog-enter min-h-11 w-full">
                  <Link to={showsHref} replace>
                    View show history
                  </Link>
                </Button>
              ) : (
                <Button asChild className="dog-enter min-h-11 w-full gap-1.5">
                  {/* Carries this dog through browse -> show detail -> the entry wizard, which
                      preselects it if it is still enterable (MYK9-519). Still the ordinary
                      browse page, not a second entry flow. */}
                  <Link to={enterShowHref}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Enter a show
                  </Link>
                </Button>
              )}
            </div>
          )}
          {career}
        </>
      }
    />
  );
};

export default DogHero;
