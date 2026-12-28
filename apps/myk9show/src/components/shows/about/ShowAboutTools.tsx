import { Link } from 'react-router-dom';
import { ChevronRight, Mail } from 'lucide-react';
import { ShowActivitySection } from '@/features/show-activity/ShowActivitySection';
import { ShowAboutAccessCodesLink } from './ShowAboutAccessCodesLink';
import { DETAILS_PANEL, DETAILS_SECTION_HEADING } from './detailsStyles';

/**
 * Tools & logs (MYK9-3253): Access codes, Show activity and Email delivery as rows of one list.
 * Each keeps its rules: the codes open Show Desk's shared panel over Details and are hidden
 * when judges do not score on devices, activity is manager-only and reads only once opened, and
 * Email delivery is scoped to this show.
 */
export function ShowAboutTools({
  showId,
  showName,
  showDate,
  showEndDate,
  timeZone,
  canManageShow,
  usesDeviceScoring,
}: {
  showId: string;
  showName: string;
  showDate: string | undefined;
  showEndDate?: string | undefined;
  timeZone: string;
  canManageShow: boolean;
  usesDeviceScoring: boolean | undefined;
}) {
  return (
    <section aria-labelledby="details-tools-heading" className="space-y-2">
      <h2 id="details-tools-heading" className={DETAILS_SECTION_HEADING}>
        Tools &amp; logs
      </h2>
      <div className={DETAILS_PANEL}>
        {canManageShow && (
          <ShowAboutAccessCodesLink
            showId={showId}
            showName={showName}
            showDate={showDate}
            showEndDate={showEndDate}
            usesDeviceScoring={usesDeviceScoring}
          />
        )}
        {canManageShow && (
          <ShowActivitySection
            showId={showId}
            showName={showName}
            timeZone={timeZone}
            className=""
          />
        )}
        <Link
          to={`/secretary/messages?showId=${encodeURIComponent(showId)}&view=email`}
          className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">Email delivery</span>
            <span className="block text-sm text-muted-foreground">
              Whether this show’s emails were delivered
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
