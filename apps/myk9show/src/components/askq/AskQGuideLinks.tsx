import { CircleHelp, LifeBuoy } from 'lucide-react';
import { usePageGuideUrl } from '@/features/admin-help/hooks/usePageGuideUrl';
import { helpUrl } from '@/lib/help';

const LINK_CLASS =
  'flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * The written guides, under the question box so they stay in reach during a conversation
 * (MYK9-3561). Plain links, so they render offline; the help site says it needs a connection.
 */
export function AskQGuideLinks() {
  const pageHelpUrl = usePageGuideUrl();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      {pageHelpUrl && (
        <a
          href={pageHelpUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK_CLASS}
          data-testid="page-help-link"
        >
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
          Help for this page
        </a>
      )}
      <a href={helpUrl()} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
        <LifeBuoy className="h-4 w-4" aria-hidden="true" />
        Help &amp; Guides
      </a>
    </div>
  );
}
