import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { GuestAwarePageShell } from '@/components/common/GuestAwarePageShell';
import { isUnfollowToken, unfollowByToken } from './clubFollowApi';

/**
 * MYK9-3069: the "stop these alerts" link in a follow email. Works signed out: the link carries a private
 * token that removes that one follow. A page load never changes anything (mail scanners open links); the
 * person taps once to confirm.
 */
const UnfollowPage: React.FC = () => {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // Take the private token out of the address so support tickets and analytics never capture it, and
  // keep it in the history entry, which survives a reload or remount (MYK9-3565).
  const token =
    params.get('t') ?? (location.state as { unfollowToken?: string } | null)?.unfollowToken;
  useEffect(() => {
    if (params.has('t')) {
      navigate('/unfollow', { replace: true, state: { unfollowToken: params.get('t') } });
    }
  }, [navigate, params]);
  const [state, setState] = useState<'ready' | 'working' | 'done' | 'failed'>('ready');

  if (!isUnfollowToken(token)) {
    return (
      <GuestAwarePageShell maxWidth="max-w-xl">
        <h1 className="text-2xl font-semibold">This link is not complete</h1>
        <p className="mt-2 text-muted-foreground">
          Open the link from the email again, or change the clubs you follow in your notification
          settings.
        </p>
        <Button asChild className="mt-4 min-h-11">
          <Link to="/account?section=notifications">Notification settings</Link>
        </Button>
      </GuestAwarePageShell>
    );
  }

  const confirm = async () => {
    setState('working');
    try {
      await unfollowByToken(token);
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <GuestAwarePageShell maxWidth="max-w-xl">
      {state === 'done' ? (
        <>
          <h1 className="text-2xl font-semibold">You will not get these alerts</h1>
          <p className="mt-2 text-muted-foreground">
            You stopped following that club. You can follow it again from its page any time.
          </p>
          <Button asChild variant="outline" className="mt-4 min-h-11">
            <Link to="/">Back to myK9Show</Link>
          </Button>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold">Stop these alerts?</h1>
          <p className="mt-2 text-muted-foreground">
            You will stop getting an email when this club opens entries.
          </p>
          {state === 'failed' && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              We could not save that. Check your connection and try again.
            </p>
          )}
          <Button
            className="mt-4 min-h-11"
            onClick={() => void confirm()}
            disabled={state === 'working'}
          >
            Stop these alerts
          </Button>
        </>
      )}
    </GuestAwarePageShell>
  );
};

export default UnfollowPage;
