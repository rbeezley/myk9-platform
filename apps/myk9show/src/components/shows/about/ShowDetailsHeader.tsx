import { Check, Copy, Eye } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { getShowPreviewHref } from '@/components/shows/showPreviewRoutes';
import { useCopyShowLink } from '@/features/premium/useCopyShowLink';

/**
 * The Details tab's heading (MYK9-3253): View as exhibitor and Copy link. Editing is the show
 * header's "Edit show" button (MYK9-3656), so the tab stays read-only.
 * "View as exhibitor" is the public preview, which returns here.
 */
export function ShowDetailsHeader({ showId }: { showId: string }) {
  const location = useLocation();
  const { copied, blocked, copy, url } = useCopyShowLink(showId);
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <h1 className="text-lg font-semibold sm:flex-1">Show details</h1>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            asChild
            size="touch"
            variant="outline"
            className="h-auto min-w-0 gap-2 whitespace-normal text-center"
          >
            <Link to={getShowPreviewHref(showId, `${location.pathname}${location.search}`)}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              View as exhibitor
            </Link>
          </Button>
          <Button
            type="button"
            size="touch"
            variant="outline"
            className="h-auto min-w-0 gap-2 whitespace-normal text-center"
            onClick={() => void copy()}
          >
            {copied ? (
              <Check className="h-4 w-4 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
        </div>
      </div>
      {blocked && (
        // S10 (MYK9-3190): when the device refuses to copy, the link is shown to copy by hand.
        <p className="break-all text-sm">
          <span className="text-muted-foreground">Copy this link by hand: </span>
          <span className="select-all font-medium">{url}</span>
        </p>
      )}
    </div>
  );
}
