import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowStore } from '@/store/showStore';
import {
  discardEntryDraft,
  findResumableEntryDraft,
} from '@/features/registration/findResumableEntryDraft';

/**
 * MYK9-3176: shown on the empty cart when an entry was started in the wizard and
 * saved on this device, so leaving the wizard never looks like lost work.
 */
export function ContinueEntryPrompt() {
  const { user } = useAuthContext();
  const [version, setVersion] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` re-reads storage after a discard
  const draft = useMemo(() => findResumableEntryDraft(user?.id ?? ''), [user?.id, version]);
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
        {draft.preview} picked so far. It is saved on this device.
      </p>
      <Button
        asChild
        size="lg"
        className="mt-3 h-auto min-h-12 w-full whitespace-normal py-3 text-center"
      >
        <Link to={`/shows/${draft.showId}/register`}>
          {showName ? `Continue entry for ${showName}` : 'Continue your entry'}
        </Link>
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="mt-1 min-h-11 w-full text-muted-foreground"
        onClick={() => {
          discardEntryDraft(draft);
          setVersion(v => v + 1);
        }}
      >
        Discard this entry
      </Button>
    </section>
  );
}
