import React from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { isPathAllowedInCurrentSurface } from '@/config/surface';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import { useMyFollowedClubs, useUnfollowFromList } from './useClubFollow';

/** MYK9-3069: the clubs this account follows, with Unfollow, in notification settings. */
export const FollowedClubsCard: React.FC = () => {
  const { isSignedIn } = useDirectoryViewer();
  const { data: clubs, isError, refetch } = useMyFollowedClubs(isSignedIn);
  const unfollow = useUnfollowFromList();

  if (!isSignedIn) return null;
  // Nothing followed and nothing wrong: stay out of the way until someone follows a club.
  if (!isError && (clubs?.length ?? 0) === 0 && clubs !== undefined) {
    return (
      <Card data-testid="followed-clubs">
        <CardHeader>
          <CardTitle>Clubs you follow</CardTitle>
          <CardDescription>
            You are not following any clubs. Open a club&apos;s page and choose Follow to hear when
            its entries open.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card data-testid="followed-clubs">
      <CardHeader>
        <CardTitle>Clubs you follow</CardTitle>
        <CardDescription>
          We email you once when a club you follow opens entries for a show.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1">
        {isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
            <span>Your followed clubs could not load.</span>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : (
          (clubs ?? []).map(club => (
            <div
              key={club.clubId}
              className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0"
            >
              {isPathAllowedInCurrentSurface(`/clubs/${club.clubId}`) ? (
                <Link
                  to={`/clubs/${club.clubId}`}
                  className="min-w-0 break-words font-medium text-primary underline-offset-4 hover:underline"
                >
                  {club.clubName}
                </Link>
              ) : (
                <span className="min-w-0 break-words font-medium">{club.clubName}</span>
              )}
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                disabled={unfollow.isPending}
                onClick={() =>
                  unfollow.mutate(club.clubId, {
                    onError: () => toast.error('We could not save that. Try again.'),
                  })
                }
                aria-label={`Unfollow ${club.clubName}`}
              >
                Unfollow
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
};
