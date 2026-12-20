import type { ReactNode } from 'react';
import { ChevronDown, Facebook, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LANDING_CARD_ANCHOR, isShowListingLive } from '@/features/show-workbench/publishReadiness';
import { SETUP_PUBLISH_ANCHOR } from '@/features/show-workbench/setupReadinessSignals';
import type { Show } from '@/types/show-types';
import {
  DETAILS_PANEL,
  DETAILS_SECTION_HEADING,
  DETAILS_SUBHEADING,
  PublishStateChip,
} from './detailsStyles';

const baseUrl =
  (import.meta.env.VITE_PUBLIC_URL as string | undefined) ??
  (typeof window !== 'undefined' ? window.location.origin : '');

/** The email and social share links, with the same text the old Share card sent. */
function buildShowShareLinks(
  show: Pick<Show, 'id' | 'name' | 'organization' | 'location' | 'clubName'>
) {
  const url = `${baseUrl}/shows/${show.id}`;
  const text = `${show.organization ? `${show.organization} ` : ''}Dog Show in ${show.location} · ${show.clubName}`;
  return {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    email: `mailto:?subject=${encodeURIComponent(show.name)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
  };
}

function ShareMenu({ show }: { show: Show }) {
  const links = buildShowShareLinks(show);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="touch" variant="outline" className="gap-2">
          Share
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[200px]">
        <DropdownMenuItem asChild className="min-h-11">
          <a href={links.email}>
            <Mail aria-hidden="true" />
            Share by email
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11">
          <a href={links.facebook} target="_blank" rel="noopener noreferrer">
            <Facebook aria-hidden="true" />
            Share on Facebook
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The public page's row: whether exhibitors can see the show, said apart from the premium list
 * (MYK9-3253: "Public page · Published" and "Premium list · Not published" are two facts).
 * Publishing the show itself stays the status control under the show's title.
 */
function PublicPageRow({ show }: { show: Show }) {
  const live = isShowListingLive(show.status);
  return (
    <div
      id={LANDING_CARD_ANCHOR}
      className="flex scroll-mt-20 flex-wrap items-center gap-x-4 gap-y-2 p-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={DETAILS_SUBHEADING}>Public page</h3>
          <PublishStateChip published={live} />
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {live
            ? 'Exhibitors can find and open this show.'
            : 'Exhibitors cannot see this show yet.'}
        </p>
      </div>
      <ShareMenu show={show} />
    </div>
  );
}

/**
 * Publishing and sharing, in two compact rows. The premium row is passed in (the generated or
 * the club's own premium card), so each keeps its own publish flow; the two publishes are never
 * combined. The section keeps the `#setup-publish` anchor the readiness nudges land on.
 */
export function ShowPublishingSection({
  show,
  notice,
  premiumRow,
}: {
  show: Show;
  notice?: ReactNode;
  premiumRow: ReactNode;
}) {
  return (
    <section
      id={SETUP_PUBLISH_ANCHOR}
      aria-labelledby="details-publishing-heading"
      // `scroll-mt-20` only: `target:` styles never fire on a router `<Link>` (MYK9-630 round 5).
      className="scroll-mt-20 space-y-2"
    >
      <h2 id="details-publishing-heading" className={DETAILS_SECTION_HEADING}>
        Publishing and sharing
      </h2>
      {notice}
      <div className={DETAILS_PANEL}>
        <PublicPageRow show={show} />
        {premiumRow}
      </div>
    </section>
  );
}
