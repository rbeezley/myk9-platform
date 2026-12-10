import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, Circle } from 'lucide-react';
import {
  countActiveClubMembers,
  getClubMembers,
  getClubShowManagers,
} from '@/services/database/club-memberships';

interface ClubSetupChecklistProps {
  clubId: string;
}

interface SetupLine {
  key: string;
  done: boolean;
  doneText: string;
  todoText: string;
  href: string;
}

/**
 * MYK9-2911: the club-side steps the publish list does not cover, ticked from real data and
 * linking to the Members tab that already does the work. It sits inside the first-show card (one
 * list for a new club) and is shown to the club's admins only, who are the ones who can act.
 * Not show-critical: a lookup that is loading, offline or failed shows nothing, never a wrong tick.
 */
export function ClubSetupChecklist({ clubId }: ClubSetupChecklistProps) {
  const managers = useQuery({
    queryKey: ['club-show-managers', clubId],
    queryFn: () => getClubShowManagers(clubId),
    retry: false,
  });
  const members = useQuery({
    queryKey: ['club-members', clubId],
    queryFn: () => getClubMembers(clubId),
    retry: false,
  });
  // Cached data survives a failed or paused (offline) refresh; a tick must come from a lookup that
  // just succeeded, so a failed or offline refresh hides the rows instead of showing old ones.
  const current = (q: { isSuccess: boolean; isRefetchError: boolean; fetchStatus: string }) =>
    q.isSuccess && !q.isRefetchError && q.fetchStatus !== 'paused';
  if (!managers.data || !members.data || !current(managers) || !current(members)) return null;

  const membersHref = `/clubs/${clubId}?tab=members`;
  const lines: SetupLine[] = [
    {
      key: 'secretary',
      done: managers.data.length > 0,
      doneText: 'A show secretary is appointed.',
      todoText: 'Appoint a show secretary.',
      href: membersHref,
    },
    {
      key: 'members',
      done: countActiveClubMembers(members.data) > 0,
      doneText: 'Members are on your roster.',
      todoText: 'Add your members.',
      href: membersHref,
    },
  ];

  return (
    <div className="mt-3" data-testid="club-setup-checklist">
      <h3 className="text-sm font-medium">Also set up your club</h3>
      <ul className="mt-1 space-y-1 text-sm">
        {lines.map(line => (
          <li key={line.key} className="flex items-center gap-2" data-done={line.done}>
            {line.done ? (
              <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            {line.done ? (
              <span>{line.doneText}</span>
            ) : (
              <Link className="min-h-11 py-3 underline" to={line.href}>
                {line.todoText}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
