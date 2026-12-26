/**
 * Decides whether the secretary welcome tour has anything to show on this page (MYK9-3590). Only
 * the decision ships with the show page; the cards themselves load when there is one to draw.
 */
import { useEffect } from 'react';
import { deferredPanel } from '@/components/common/deferredPanel';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import type { Show } from '@/types/show-types';
import { isShowDay } from './isShowDay';
import { useTourAnswer } from './tourAnswer';
import { useWelcomeTourStore } from './welcomeTourStore';
import type { WelcomeTourCardsProps } from './WelcomeTourCards';

const Cards = deferredPanel<WelcomeTourCardsProps>('Welcome tour', () =>
  import('./WelcomeTourCards').then(module => module.WelcomeTourCards)
);

export function WelcomeTourHost({ show, isShowDesk }: { show: Show; isShowDesk: boolean }) {
  const { user, isSecretary: holdsSecretaryRole } = useAuthContext();
  const { status, canOperate } = useShowManageScope(show.id);
  const helpOpen = useAskQPanelStore(state => state.isOpen);
  // Another show's tour or note is not this page's.
  const phase = useWelcomeTourStore(state => (state.showId === show.id ? state.phase : 'idle'));
  const end = useWelcomeTourStore(state => state.end);

  const isSecretary = status === 'resolved' && canOperate;
  // INTENT: never interrupt a show day. Replaying from Help stays available; that was asked for.
  // Invited as a secretary only: a site admin looking in can still take it from Help.
  const eligible = isShowDesk && isSecretary && holdsSecretaryRole && !isShowDay(show, new Date());
  const { answer, markAnswered } = useTourAnswer(user?.id, eligible);

  // Seeing the tour or its note is an answer too, however it was started: no invitation after it.
  useEffect(() => {
    if (phase !== 'idle') markAnswered();
  }, [phase, markAnswered]);

  const invite = eligible && answer === 'unanswered' && phase === 'idle' && !helpOpen;
  const view = !isShowDesk ? null : phase !== 'idle' ? phase : invite ? 'invite' : null;

  // Mounted only when there is a card to draw, so nothing loads for a secretary who has answered.
  if (view === null) return null;
  // The invitation was not asked for, so failing to load it says nothing.
  return <Cards requested={view !== 'invite'} onDismiss={end} view={view} showId={show.id} />;
}
