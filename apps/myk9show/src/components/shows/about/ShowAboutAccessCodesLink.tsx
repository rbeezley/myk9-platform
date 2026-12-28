import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight, KeyRound } from 'lucide-react';
import { SHOW_DESK_TOOL_PARAM } from '@/features/actions/showToolActions';
import { ShowAccessCodesCard } from '@/components/secretary/ShowAccessCodesCard';

const ShowDeskToolPanel = lazy(() =>
  import('@/features/show-map/ShowDeskToolsSheet').then(module => ({
    default: module.ShowDeskToolPanel,
  }))
);

const ACCESS_CODES_TOOL_ID = 'access-codes';

/** Show Desk with the Access codes panel open: the same `?tool=` link the Actions menu row uses. */
export function getAccessCodesHref(showId: string): string {
  const params = new URLSearchParams({ [SHOW_DESK_TOOL_PARAM]: ACCESS_CODES_TOOL_ID });
  return `/shows/${encodeURIComponent(showId)}?${params.toString()}`;
}

/**
 * Details' manager row for the access codes (MYK9-1987). MYK9-3253: the row opens the SAME shared
 * panel Show Desk hosts (`ShowDeskToolPanel` with `ShowAccessCodesCard`), but over Details, so the
 * Details tab stays selected and visible behind it with no Show Desk flash. The panel is keyed by
 * `?tool=access-codes` on this page's URL: opening pushes history, so Back closes it; Close and
 * Escape remove the param. The page does not scroll, and focus returns to this row on close.
 * Direct Show Desk links (`getAccessCodesHref`, the Show tools menu) are unchanged. Hidden when
 * "Judges score on devices" is explicitly off, like the Show Desk entry; an unknown value keeps it.
 * Codes are only ever inside the panel, never in this row or its URL.
 */
export function ShowAboutAccessCodesLink({
  showId,
  showName,
  showDate,
  showEndDate,
  usesDeviceScoring,
}: {
  showId: string;
  showName?: string | undefined;
  showDate?: string | undefined;
  showEndDate?: string | undefined;
  usesDeviceScoring: boolean | undefined;
}) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const open = searchParams.get(SHOW_DESK_TOOL_PARAM) === ACCESS_CODES_TOOL_ID;
  const rowRef = useRef<HTMLAnchorElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) rowRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  if (usesDeviceScoring === false) return null;

  const params = new URLSearchParams(location.search);
  params.set(SHOW_DESK_TOOL_PARAM, ACCESS_CODES_TOOL_ID);
  return (
    <>
      <Link
        ref={rowRef}
        to={{ pathname: location.pathname, search: `?${params.toString()}` }}
        preventScrollReset
        className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">Access codes</span>
          <span className="block text-sm text-muted-foreground">
            Codes for judges and ringside phones
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <Suspense fallback={null}>
        <ShowDeskToolPanel
          tools={[
            {
              id: ACCESS_CODES_TOOL_ID,
              group: 'show-day',
              title: 'Access codes',
              summary: 'Share judge and ringside entry codes',
              content: (
                <ShowAccessCodesCard
                  showId={showId}
                  {...(showName !== undefined && { showName })}
                  {...(showDate !== undefined && { showDate })}
                  {...(showEndDate !== undefined && { showEndDate })}
                  canLoadCodes
                  canRegenerate
                  inPanel
                />
              ),
            },
          ]}
        />
      </Suspense>
    </>
  );
}
