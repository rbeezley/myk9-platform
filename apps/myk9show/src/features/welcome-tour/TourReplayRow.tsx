import { Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { useWelcomeTourStore } from './welcomeTourStore';

/** "Show me around" in the Help panel, on a show the viewer is secretary of. */
export function TourReplayRow({ showId }: { showId: string }) {
  const { status, canOperate } = useShowManageScope(showId);
  const navigate = useNavigate();
  if (status !== 'resolved' || !canOperate) return null;

  const replay = () => {
    useAskQPanelStore.getState().close();
    // Replace, like a tab click, so Back still leaves the show.
    navigate(`/shows/${showId}`, { replace: true });
    useWelcomeTourStore.getState().start(showId);
  };

  return (
    <button
      type="button"
      onClick={replay}
      className="flex min-h-16 w-full items-center gap-3 rounded-xl border-2 border-primary bg-card px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        <Play className="h-4 w-4" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-base font-semibold">Show me around</span>
        <span className="block text-sm text-muted-foreground">
          Quick tour of your show, under 2 minutes
        </span>
      </span>
    </button>
  );
}
