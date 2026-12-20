import { Link } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BreadcrumbItem {
  label: string;
  href: string;
  onClick?: () => void;
}

interface PageHeaderProps {
  breadcrumbs: BreadcrumbItem[];
  title: string;
  actions?: React.ReactNode;
  className?: string;
  /**
   * Render the page title visibly instead of screen-reader-only. Opt-in so
   * existing pages that paint their own title are untouched; use it on pages
   * where the largest visible heading would otherwise be a section label.
   */
  showTitle?: boolean;
  /**
   * The page's `DetailHero` is its `h1` (`headingLevel={1}`), so render no title
   * here at all: one page, one `h1`.
   */
  omitTitle?: boolean;
  /**
   * Hide the breadcrumb trail below `sm`, where it repeats the page title and costs a 44 px row
   * before the content (MYK9-2989). The title stays.
   */
  hideBreadcrumbOnPhone?: boolean;
}

export function PageHeader({
  breadcrumbs,
  title,
  actions,
  className,
  showTitle = false,
  omitTitle = false,
  hideBreadcrumbOnPhone = false,
}: PageHeaderProps) {
  // Ancestors folded into "…" below `sm`: everything before the immediate parent.
  // A trail that opens with a "Home" crumb (a manager's show page) lets the home icon carry that
  // crumb's destination instead of showing both (MYK9-3106).
  const homeCrumb = breadcrumbs[0]?.label === 'Home' ? breadcrumbs[0] : undefined;
  const crumbs = homeCrumb ? breadcrumbs.slice(1) : breadcrumbs;
  const foldCount = Math.max(0, crumbs.length - 2);
  return (
    <div className={cn('space-y-1', className)}>
      {!showTitle && !omitTitle && <h1 className="sr-only">{title}</h1>}
      {/* Wrap, don't overflow: on phones the actions drop below the
          breadcrumb instead of pushing the page into a horizontal pan. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* min-w-0 down the chain lets a long trail truncate instead of widening
            the page (MYK9-1065); middle crumbs shrink first, labels keep their
            full text in `title`, and below `sm` all but the parent fold into "…". */}
        <nav
          aria-label="Breadcrumb"
          className={cn(
            'flex min-w-0 max-w-full items-center gap-1.5 text-sm text-muted-foreground',
            hideBreadcrumbOnPhone && 'hidden sm:flex'
          )}
        >
          {/* -my-2 keeps the breadcrumb row its original height while giving the
              only tap target in it a 44px box instead of the old 24px. */}
          <Link
            to={homeCrumb?.href ?? '/'}
            onClick={homeCrumb?.onClick}
            aria-label="Home"
            className="-my-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Home className="h-4 w-4" />
          </Link>
          {foldCount > 0 && (
            <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5 sm:hidden">
              <ChevronRight className="h-3.5 w-3.5" />…
            </span>
          )}
          {crumbs.map((item, i) => {
            const isLast = i === crumbs.length - 1;
            const isMiddle = i > 0 && !isLast;
            return (
              <span
                key={item.href}
                className={cn(
                  // An ancestor crumb's floor is its chevron, gap and 44px link (64px), so a long
                  // current-page label cannot squeeze the link out over the next chevron.
                  'flex items-center gap-1.5',
                  isLast ? 'min-w-0' : 'min-w-16',
                  isMiddle && 'shrink-[3]',
                  i < foldCount && 'hidden sm:flex'
                )}
              >
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                {isLast ? (
                  <span
                    aria-current="page"
                    title={item.label}
                    className="truncate font-medium text-foreground"
                  >
                    {item.label}
                  </span>
                ) : (
                  // -my-3/py-3 and min-w-11 give the crumb a 44px tap box without
                  // changing the row's height (MYK9-3289), as the Home link does.
                  <Link
                    to={item.href}
                    onClick={item.onClick}
                    title={item.label}
                    className="-my-3 block min-w-11 truncate rounded-sm py-3 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.label}
                  </Link>
                )}
              </span>
            );
          })}
        </nav>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {showTitle && <h1 className="text-2xl font-semibold text-foreground">{title}</h1>}
    </div>
  );
}
