/**
 * The dog's photo on the show page, or the paw and initial the Dogs pages use when there is none.
 *
 * @module components/shows/tabs/showEntries/DogPortrait
 */

import { useState } from 'react';
import { PawPrint } from 'lucide-react';
import { cn } from '@/lib/utils';

export function DogPortrait({
  name,
  imageUrl,
  compact = false,
}: {
  name: string;
  imageUrl?: string | undefined;
  compact?: boolean;
}) {
  // A photo that cannot load (offline, deleted) falls back to the paw, never a broken image.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = Boolean(imageUrl) && failedUrl !== imageUrl;

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-muted',
        compact ? 'h-14 w-14' : 'h-20 w-20 sm:h-28 sm:w-28'
      )}
    >
      {showPhoto ? (
        <img
          src={imageUrl}
          alt={`${name}'s photo`}
          onError={() => setFailedUrl(imageUrl ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <>
          <PawPrint className="absolute h-3/4 w-3/4 text-primary/15" aria-hidden="true" />
          <span className="relative text-2xl font-bold text-foreground" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase()}
          </span>
        </>
      )}
    </div>
  );
}
