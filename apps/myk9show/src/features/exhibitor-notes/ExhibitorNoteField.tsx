import { useEffect, useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useCurrentPersonId } from '@/hooks/useCurrentPersonId';
import { cn } from '@/lib/utils';
import { EXHIBITOR_NOTE_MAX_LENGTH, fetchOwnExhibitorNote } from './exhibitorNotes';
import { exhibitorNoteDraftKey, useExhibitorNoteDraftStore } from './exhibitorNoteDraftStore';

export const EXHIBITOR_NOTE_LABEL = 'Note to the show secretary (optional)';
export const EXHIBITOR_NOTE_HELP =
  'For example, arriving late or a question about your run. The secretary sees it with your entry. Other exhibitors never do.';

/**
 * MYK9-3095: the exhibitor's optional note to the show secretary, on the Payment step of her own
 * entry. It is saved when she submits or pays (`saveExhibitorNoteDraft`), before anything is
 * filed, and it comes back pre-filled the next time she enters this show.
 */
export function ExhibitorNoteField({ showId }: { showId: string }) {
  const { user } = useAuthContext();
  const personId = useCurrentPersonId();
  const key = exhibitorNoteDraftKey(user?.id ?? 'anonymous', showId);
  const draft = useExhibitorNoteDraftStore(state => state.drafts[key]);
  const setText = useExhibitorNoteDraftStore(state => state.setText);
  const setLoaded = useExhibitorNoteDraftStore(state => state.setLoaded);
  const fieldId = useId();
  const helpId = `${fieldId}-help`;
  const countId = `${fieldId}-count`;

  const query = useQuery({
    queryKey: ['exhibitor-note', 'own', showId, personId],
    queryFn: () => fetchOwnExhibitorNote(showId, personId as string),
    enabled: !!personId && !!showId,
    staleTime: 60_000,
  });
  const loaded = query.isSuccess ? (query.data ?? null) : undefined;
  useEffect(() => {
    if (loaded !== undefined) setLoaded(key, loaded);
  }, [key, loaded, setLoaded]);

  const text = draft?.text ?? '';
  const tooLong = text.trim().length > EXHIBITOR_NOTE_MAX_LENGTH;

  return (
    <section className="space-y-2" aria-label="Note to the secretary">
      <Label htmlFor={fieldId} className="text-base font-semibold normal-case tracking-normal">
        {EXHIBITOR_NOTE_LABEL}
      </Label>
      <p id={helpId} className="text-sm text-muted-foreground">
        {EXHIBITOR_NOTE_HELP}
      </p>
      <Textarea
        id={fieldId}
        value={text}
        rows={3}
        maxLength={EXHIBITOR_NOTE_MAX_LENGTH}
        aria-describedby={`${helpId} ${countId}`}
        aria-invalid={tooLong || undefined}
        onChange={event => setText(key, event.target.value)}
      />
      <p
        id={countId}
        className={cn('text-right text-xs text-muted-foreground', tooLong && 'text-destructive')}
      >
        {text.length} of {EXHIBITOR_NOTE_MAX_LENGTH} characters
      </p>
    </section>
  );
}
