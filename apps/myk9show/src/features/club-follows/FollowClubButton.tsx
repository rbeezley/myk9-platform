import React from 'react';
import { toast } from 'sonner';
import { Bell, BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import { useClubFollowState, useToggleClubFollow } from './useClubFollow';

/**
 * MYK9-3069: Follow this club, on the club page. Shown only to a signed-in account, and only when the club
 * has turned following on (the server says so; a visitor never sees a button that would be refused).
 */
export const FollowClubButton: React.FC<{ clubId: string }> = ({ clubId }) => {
  const { isSignedIn } = useDirectoryViewer();
  const { data } = useClubFollowState(clubId, isSignedIn);
  const toggle = useToggleClubFollow(clubId);

  if (!isSignedIn || !data?.enabled) return null;

  const following = data.following;
  const onClick = () =>
    toggle.mutate(!following, {
      onSuccess: () =>
        toast.success(
          following ? 'You stopped following this club.' : 'You are following this club.'
        ),
      onError: () => toast.error('We could not save that. Check your connection and try again.'),
    });

  return (
    <div className="space-y-1" data-testid="follow-club">
      <Button
        type="button"
        variant={following ? 'outline' : 'default'}
        className="min-h-11"
        onClick={onClick}
        disabled={toggle.isPending}
      >
        {following ? (
          <BellRing className="mr-2 h-4 w-4" aria-hidden="true" />
        ) : (
          <Bell className="mr-2 h-4 w-4" aria-hidden="true" />
        )}
        {following ? 'Following' : 'Follow this club'}
      </Button>
      <p className="text-sm text-muted-foreground">
        {following
          ? 'We will email you the moment this club opens entries for a show. Tap again to stop.'
          : 'Get one email when this club opens entries for a show.'}
      </p>
    </div>
  );
};
