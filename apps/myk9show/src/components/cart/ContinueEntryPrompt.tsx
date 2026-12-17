import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowStore } from '@/store/showStore';
import { findResumableEntryDraft } from '@/features/registration/findResumableEntryDraft';

/**
 * MYK9-3176: shown on the empty cart when an entry was started in the wizard and
 * saved on this device, so leaving the wizard never looks like lost work.
 */
export function ContinueEntryPrompt() {
  const { user } = useAuthContext();
  const draft = useMemo(() => findResumableEntryDraft(user?.id ?? ''), [user?.id]);
  const showName = useShowStore(state =>
    draft ? (state.shows.find(show => show.id === draft.showId)?.name ?? null) : null
  );
  if (!draft) return null;
  return (
    <section
      className="mb-6 w-full max-w-md rounded-xl border border-primary/30 bg-primary/5 p-4 text-left"
      data-testid="cart-continue-entry"
    >
      <h2 className="text-base font-semibold">Your entry is saved</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {showName ? `${showName}: ` : ''}
        {draft.preview} picked so far. Nothing is lost.
      </p>
      <Button asChild size="lg" className="mt-3 w-full">
        <Link to={`/shows/${draft.showId}/register`}>
          {showName ? `Continue entry for ${showName}` : 'Continue your entry'}
        </Link>
      </Button>
    </section>
  );
}
