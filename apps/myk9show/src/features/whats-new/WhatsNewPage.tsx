import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { PageShell } from '@/components/common/PageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { WHATS_NEW_ENTRIES, type WhatsNewEntry } from './entries';
import { audiencesFor, formatEntryDate, newEntryIds, visibleEntries } from './listModel';
import { markSeen, parseSeenIds, readSeenSnapshot } from './seenEntries';

const LINK_CLASS =
  'inline-flex min-h-11 items-center gap-1 rounded-md text-base font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// The roles /secretary/dashboard admits.
const MANAGER_ROLES = [UserRole.SECRETARY, UserRole.SITE_ADMIN];

function EntryLink({ link }: { link: NonNullable<WhatsNewEntry['link']> }) {
  if ('guideHref' in link) {
    return (
      <a href={link.guideHref} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
        {link.label}
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
      </a>
    );
  }
  return (
    <Link to={link.to} className={LINK_CLASS}>
      {link.label}
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  );
}

export default function WhatsNewPage() {
  const { hasRole, getUserRoles } = useAuthContext();
  // Read once, before this visit is recorded, so New labels stay for the whole visit.
  const [newIds] = useState(() => newEntryIds(WHATS_NEW_ENTRIES, parseSeenIds(readSeenSnapshot())));
  const [showOlder, setShowOlder] = useState(false);

  useEffect(() => {
    markSeen(WHATS_NEW_ENTRIES.map(entry => entry.id));
  }, []);

  const isManager = MANAGER_ROLES.some(role => hasRole(role));
  const entries = visibleEntries(WHATS_NEW_ENTRIES, newIds, showOlder);
  const hasOlder = entries.length < WHATS_NEW_ENTRIES.length;
  const groups = audiencesFor(getUserRoles())
    .map(audience => ({
      ...audience,
      entries: entries.filter(entry => entry.audience === audience.id),
    }))
    .filter(group => group.entries.length > 0);

  return (
    <PageShell maxWidth="max-w-3xl">
      <header id="whats-new-top" className="space-y-3">
        <h1 className="text-2xl font-bold sm:text-3xl">What&apos;s new</h1>
        <p className="text-base text-muted-foreground">
          Recent changes to myK9Show. Updates marked New were added since you last looked.
        </p>
        <nav aria-label="Jump to a role" className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold">Jump to</span>
          {groups.map(group => {
            const count = group.entries.filter(entry => newIds.has(entry.id)).length;
            return (
              <Button key={group.id} asChild variant="outline" size="touch" className="text-base">
                <a href={`#whats-new-${group.id}`}>
                  {group.jump}
                  {count > 0 && ` (${count} new)`}
                </a>
              </Button>
            );
          })}
        </nav>
      </header>

      {groups.map(group => (
        <section
          key={group.id}
          id={`whats-new-${group.id}`}
          aria-labelledby={`whats-new-${group.id}-heading`}
          className="scroll-mt-20"
        >
          <h2 id={`whats-new-${group.id}-heading`} className="pb-2 text-xl font-bold">
            {group.heading}
          </h2>
          <ul>
            {group.entries.map(entry => (
              <li key={entry.id} className="flex flex-col gap-2 border-t py-5 sm:flex-row sm:gap-6">
                <div className="flex items-center gap-2 sm:w-20 sm:shrink-0 sm:flex-col sm:items-start">
                  <span className="text-sm font-semibold text-muted-foreground">
                    {formatEntryDate(entry.date)}
                  </span>
                  {newIds.has(entry.id) && (
                    <Badge variant="outline" className="border-primary text-sm text-primary">
                      New
                    </Badge>
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-lg font-bold leading-snug">{entry.title}</h3>
                  <p className="text-base leading-relaxed">{entry.body}</p>
                  {/* A secretary link would only refuse anyone else. */}
                  {entry.link && (entry.audience !== 'secretary' || isManager) && (
                    <EntryLink link={entry.link} />
                  )}
                </div>
              </li>
            ))}
          </ul>
          <a href="#whats-new-top" className={`${LINK_CLASS} sm:hidden`}>
            Back to top
          </a>
        </section>
      ))}

      {hasOlder && (
        <Button variant="outline" size="touch" onClick={() => setShowOlder(true)}>
          Show older changes
        </Button>
      )}
    </PageShell>
  );
}
