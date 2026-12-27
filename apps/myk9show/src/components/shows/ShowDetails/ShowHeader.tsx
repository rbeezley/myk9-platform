import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatDateRange } from '@/utils/date-format';
import type { HeroParent } from '@/components/common/DetailHero';
import { cn } from '@/lib/utils';
import { usePublishedHeightVar } from '@/hooks/usePublishedHeightVar';
import { SHOW_HEADER_CLASS, SHOW_HEADER_HEIGHT_VAR } from './showStickyLayout';
import { useClaimShowsPaneToggle } from './showsPaneToggleSlot';
import { loadShowHeaderFont, type ShowHeaderAccent } from './showHeaderAccent';

interface ShowHeaderProps {
  name: string;
  organization?: string | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
  parent?: HeroParent | undefined;
  /**
   * Render the host club as a link when the viewer may follow it (the exhibitor's header, MYK9-930).
   * The secretary's stays plain text: a link needs a 44px target, which her one line has no room for.
   */
  linkParent?: boolean;
  /** `null` while entry counts are unavailable, so no false zero shows. */
  entryCount: number | null;
  /** The device line (offline copy), live status and presence. */
  controls: React.ReactNode;
  /** The show's one status line (status, plus a publishing nudge), under the name. */
  status?: React.ReactNode;
  /**
   * Give the status line its own row under the name and the device controls (MYK9-3276): inline,
   * the 44px change button and the publishing nudge stacked three lines tall in the name's narrow
   * column. Every management tab sets it, so the header keeps one shape (MYK9-3428).
   */
  statusOnOwnRow?: boolean;
  /**
   * The status as a plain word (MYK9-3276). A phone then shows it on the facts line, and what is
   * left of the status line shares a row with the device controls. Needs `statusOnOwnRow`.
   */
  phoneStatusWord?: string | undefined;
  /**
   * A phone's way back to the list (MYK9-2969): the breadcrumb row is not drawn below `sm`, so a
   * 44px chevron beside the name takes its place. Home stays in the menu.
   */
  backHref?: string | undefined;
  /** The chevron's accessible name; "Back to Shows" when the list is where it goes. */
  backLabel?: string | undefined;
  /** The show's own menu (MYK9-3284), in the name row's right-hand corner like a trial card's. */
  menu?: React.ReactNode;
  /**
   * The show's one visible action (MYK9-3656): beside the name, or under the facts line on a phone.
   */
  action?: React.ReactNode;
  /** Let the name wrap on every width, so a long name is readable on a phone (no hover there). */
  wrapName?: boolean;
  /** The public style's accent behind the name and facts (an entered exhibitor's header). */
  accent?: ShowHeaderAccent | undefined;
}

/**
 * The show's header on every management tab: name, dates and the status controls in one line,
 * pinned under the app header from `lg` up. The show's facts live on the Details tab, not behind a
 * control here (MYK9-1683). Its height is measured and published as `--show-header-h` (see
 * `showStickyLayout`), since the controls wrap on a narrow window.
 * The host club is plain text, not a link: a link here would need a 44px target (docs/INTENT.md),
 * which does not fit one line.
 */
export const ShowHeader: React.FC<ShowHeaderProps> = ({
  name,
  organization,
  startDate,
  endDate,
  parent,
  linkParent = false,
  entryCount,
  controls,
  status,
  statusOnOwnRow = false,
  phoneStatusWord,
  wrapName = false,
  menu,
  action,
  backHref,
  backLabel = 'Back to Shows',
  accent,
}) => {
  const font = accent?.font;
  useEffect(() => {
    if (font) loadShowHeaderFont(font);
  }, [font]);
  const headerRef = useRef<HTMLDivElement>(null);
  usePublishedHeightVar(headerRef, SHOW_HEADER_HEIGHT_VAR);
  // The folded Shows list's button sits beside the name instead of on a row above it (MYK9-1989).
  const paneToggle = useClaimShowsPaneToggle();
  const sharesPhoneRow = statusOnOwnRow && Boolean(status) && Boolean(phoneStatusWord);
  const dates = startDate ? formatDateRange(startDate, endDate ?? startDate) : '';
  const facts = [
    dates,
    entryCount === null ? '' : `${entryCount}\u00a0${entryCount === 1 ? 'entry' : 'entries'}`,
  ].filter(Boolean);

  return (
    <div
      ref={headerRef}
      data-testid="show-header"
      className={cn(
        // Phones: the name (two lines at most) and facts on top, so Show Desk starts in the top half
        // of a 375x812 screen (MYK9-1729); a device line that needs words takes its own row under
        // them. From lg it is one line (name, controls).
        'group/header flex flex-wrap items-center gap-x-3 gap-y-0 max-sm:gap-x-1 border-b border-border bg-background py-1 lg:gap-y-0 lg:py-1',
        // Phones: the breadcrumb row is gone, so the header also gives back most of the page's top gap.
        // One line (name, controls) unless the status line takes its own row below them.
        !statusOnOwnRow && 'lg:flex-nowrap',
        backHref && 'max-sm:!-mt-4',
        SHOW_HEADER_CLASS
      )}
    >
      {paneToggle && <div className="shrink-0">{paneToggle}</div>}
      {/* The name keeps a floor; the controls wrap onto a second line before it truncates. */}
      <div
        data-show-style={accent?.style}
        className={cn(
          'min-w-0 flex-1 basis-48 lg:min-w-[14rem]',
          accent && 'my-1 rounded-lg px-3 py-2',
          // The light papers give way to the app's own surface in dark mode (MYK9-3428 follow-up);
          // Banner's club color is already dark. `!` because the paper is an inline style.
          accent && accent.style !== 'banner' && 'dark:!bg-card dark:!text-foreground',
          accent?.style === 'gazette' && 'dark:!border-foreground/40'
        )}
        style={accent?.block}
      >
        {/* The button sits beside the name and facts, and under them on a phone. */}
        <div
          className={
            action ? 'flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4' : undefined
          }
        >
          <div className="min-w-0">
            {/* MYK9-3342: at enlarged phone text the back link, badge and menu alone are wider than the
            screen, so they wrap under the name instead of squeezing it to nothing. The name grows
            from a 4rem floor up to its own width, so at standard text the row is unchanged. */}
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {backHref && (
                <Link
                  to={backHref}
                  aria-label={backLabel}
                  className="-ml-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden />
                </Link>
              )}
              <h1
                title={name}
                style={accent?.title}
                className={cn(
                  'min-w-0 max-w-max grow basis-16 text-lg font-semibold leading-tight max-sm:text-base',
                  wrapName
                    ? 'break-words'
                    : // Beside the button a one-line name was cut to a few words at 1024px (MYK9-3656).
                      action
                      ? 'line-clamp-2 break-words'
                      : 'max-sm:line-clamp-2 max-sm:break-words lg:truncate'
                )}
              >
                {name}
              </h1>
              {organization && (
                <Badge variant="default" className={menu ? 'max-sm:hidden' : undefined}>
                  {organization}
                </Badge>
              )}
            </div>
            <div
              className={cn(
                'mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs',
                !accent && 'text-muted-foreground',
                // The status word needs the width under the menu to stay on this line. Not while "Saved"
                // sits beside the menu: the line would run under it.
                sharesPhoneRow &&
                  menu &&
                  'max-sm:group-[:not(:has([data-offline-saved]))]/header:-mr-12'
              )}
            >
              {parent &&
                (linkParent && parent.href ? (
                  // 44x44 at every width (docs/INTENT.md).
                  <Link
                    to={parent.href}
                    className={cn(
                      'inline-flex min-h-11 min-w-11 items-center rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      // The theme's colors are not the paper's, so an accented link keeps its own ink.
                      accent ? 'focus-visible:ring-current' : 'hover:text-foreground'
                    )}
                  >
                    {parent.label}
                  </Link>
                ) : (
                  <span className={backHref ? 'max-md:hidden' : undefined}>{parent.label}</span>
                ))}
              {/* A phone's name row holds "Saved" and the menu, so the badge drops here (MYK9-3428). */}
              {menu && organization && (
                <Badge variant="default" className="sm:hidden">
                  {organization}
                </Badge>
              )}
              {facts.map(fact => (
                <span key={fact}>{fact}</span>
              ))}
              {sharesPhoneRow && (
                <span className="font-medium text-foreground sm:hidden">{phoneStatusWord}</span>
              )}
              {!statusOnOwnRow &&
                status &&
                // A status chip is tinted for the app's own ground, which an accent's paper is not in
                // both themes, so it keeps that ground under it.
                (accent ? (
                  <span className="inline-flex rounded-full bg-background">{status}</span>
                ) : (
                  status
                ))}
            </div>
          </div>
          {action && <div className="shrink-0 max-sm:mb-2">{action}</div>}
        </div>
      </div>
      {/* On a phone the device line takes its own row under the status line, unless it is only
          the quiet "Saved" (MYK9-3428), which sits on the name row beside the menu. With other
          people's avatars it keeps its own row, so they can never push the menu off its corner. */}
      <div
        className={cn(
          'order-1 flex w-full min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-0 has-[[data-offline-saved]]:order-none has-[[data-offline-saved]]:w-auto max-sm:has-[[data-presence]]:!order-1 max-sm:has-[[data-presence]]:!w-full lg:w-auto lg:flex-initial lg:justify-end lg:gap-x-2 lg:gap-y-2 lg:has-[[data-offline-saved]]:order-1',
          // Beside the status line on a phone, at the right; it wraps below when both do not fit.
          // The quiet "Saved" stays on the name row and must not take the name's width.
          sharesPhoneRow &&
            'max-sm:w-auto max-sm:grow max-sm:justify-end max-sm:has-[[data-offline-saved]]:grow-0'
        )}
      >
        {controls}
      </div>
      {/* The show's menu is the far upper right corner of the header (MYK9-3428). */}
      {menu && (
        <div
          className={cn(
            'flex shrink-0 justify-end empty:hidden lg:order-2',
            // An accent's block is taller than the menu, so the menu holds its top corner.
            accent && 'mt-1 self-start',
            action && 'max-sm:self-start',
            // Keeps the menu clear of the facts line that now runs under it.
            sharesPhoneRow && 'max-sm:group-[:not(:has([data-offline-saved]))]/header:self-start'
          )}
        >
          {menu}
        </div>
      )}
      {/* Ends the name row, so the status line cannot climb up beside the name. */}
      {sharesPhoneRow && <div aria-hidden="true" className="h-0 w-full sm:hidden" />}
      {statusOnOwnRow && status && (
        <div
          className={cn(
            'mt-2 w-full min-w-0 pb-1 text-xs text-muted-foreground lg:order-3 lg:basis-full',
            // `order-1` with the controls, and first in that order by coming first in the row.
            sharesPhoneRow && 'max-sm:mt-0 max-sm:w-auto max-sm:pb-0'
          )}
        >
          {status}
        </div>
      )}
    </div>
  );
};
