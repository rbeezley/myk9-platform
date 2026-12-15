import React from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import { useClubFollowAdminState, useSetClubFollowEnabled } from './useClubFollow';

/**
 * MYK9-3069: the club's switch for follower alerts, shown to this club's admins and secretary (the server
 * refuses anyone else). Off by default. Turning it off hides Follow and stops alerts; follows are kept.
 */
export const ClubFollowSettingCard: React.FC<{ clubId: string }> = ({ clubId }) => {
  const { isSignedIn } = useDirectoryViewer();
  const { data, isError } = useClubFollowAdminState(clubId, isSignedIn);
  const setEnabled = useSetClubFollowEnabled(clubId);

  // A person without the right sees nothing: the server said no, so the card does not exist for them.
  if (isError || !data) return null;

  return (
    <Card data-testid="club-follow-setting">
      <CardHeader>
        <CardTitle className="text-base">Let exhibitors follow this club</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            Followers get one email when you open entries for a show. It is the only message they
            get.
          </p>
          <Switch
            checked={data.enabled}
            disabled={setEnabled.isPending}
            aria-label="Let exhibitors follow this club"
            onCheckedChange={checked =>
              setEnabled.mutate(checked, {
                onError: () => toast.error('We could not save that. Try again.'),
              })
            }
          />
        </div>
        <p className="text-sm text-muted-foreground">
          {data.followerCount === 1 ? '1 follower.' : `${data.followerCount} followers.`}
        </p>
      </CardContent>
    </Card>
  );
};
