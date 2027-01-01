import { Link } from 'react-router-dom';
import { useViewerPersonId } from '@/components/dogs/DogDetailsMain/useDogViewerRelationship';
import { buttonVariants } from '@/components/ui/button';
import { withEntryDogContext } from '@/features/registration/entryDogContext';
import { useDogWithQuery } from '@/hooks/useDogStoreCompat';
import { getDogDisplayName } from '@/types/dog-types';

interface ManagerEnterDogButtonProps {
  showId: string;
  entryDogId: string | null;
  /** The signed-in show page would offer "Enter this show". */
  canEnter: boolean;
}

/**
 * MYK9-3730: Show Desk has no entry button, so a manager who pressed "Enter a
 * show" on their own dog gets one here. Another owner's dog is entered with
 * "Add entry". It is drawn from whatever is loaded now and updates as more
 * arrives; nothing is decided once and kept.
 */
export function ManagerEnterDogButton({ entryDogId, ...props }: ManagerEnterDogButtonProps) {
  if (!entryDogId || !props.canEnter) return null;
  return <OwnDogButton {...props} entryDogId={entryDogId} />;
}

function OwnDogButton({ showId, entryDogId }: { showId: string; entryDogId: string }) {
  const { dog } = useDogWithQuery(entryDogId);
  const viewerPersonId = useViewerPersonId();
  if (!dog || !viewerPersonId) return null;
  if (dog.ownerId !== viewerPersonId && dog.coOwnerId !== viewerPersonId) return null;
  return (
    <div className="mb-3 flex max-sm:px-4">
      <Link
        to={withEntryDogContext(`/shows/${showId}/register`, entryDogId)}
        className={buttonVariants({ variant: 'default' })}
      >
        Enter {getDogDisplayName(dog)}
      </Link>
    </div>
  );
}
