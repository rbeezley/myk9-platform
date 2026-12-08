import { Mail } from 'lucide-react';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';

interface ShowSecretaryLineProps {
  showId: string;
  /** Names the show when the judge has classes at more than one; omitted for a single show. */
  showName?: string | undefined;
}

/**
 * "Show secretary: Name, email" under today's classes (MYK9-2879), so a judge can reach the
 * secretary without hunting for the show page. It reads the show page's own officials list
 * (`get_show_officials`, already public for a visible show) and adds no new exposure: email only,
 * never a phone. Online-only: with no answer (offline, error, no secretary named) it renders
 * nothing rather than a placeholder.
 */
export function ShowSecretaryLine({ showId, showName }: ShowSecretaryLineProps) {
  const { data } = useShowOfficials(showId);
  const secretary = data?.secretaries[0];
  if (!secretary) return null;
  const name = `${secretary.firstName} ${secretary.lastName}`.trim();
  if (!name) return null;
  return (
    <p
      data-testid="judge-show-secretary"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
    >
      <span>
        {showName ? `${showName} secretary: ` : 'Show secretary: '}
        <span className="font-medium text-foreground">{name}</span>
      </span>
      {secretary.email && (
        <a
          href={`mailto:${secretary.email}`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden />
          {secretary.email}
        </a>
      )}
    </p>
  );
}
