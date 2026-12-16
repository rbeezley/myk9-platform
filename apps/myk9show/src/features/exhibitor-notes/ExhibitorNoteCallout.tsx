import { MessageSquareText } from 'lucide-react';
import type { ExhibitorNote } from './exhibitorNotes';

export const EXHIBITOR_NOTE_HEADING = 'Note from the exhibitor';

function formatLeftAt(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * MYK9-3095: the note an exhibitor left for the secretary at checkout, in full, at the top of
 * their opened entry form. Read-only: it is the exhibitor's words (a reply goes through Email
 * exhibitor; the secretary's own notes are the private notes further down).
 */
export function ExhibitorNoteCallout({
  note,
  notByDogOwner = false,
}: {
  note: ExhibitorNote;
  /** The note's author placed this form but does not own its dogs (Email exhibitor reaches the owner). */
  notByDogOwner?: boolean;
}) {
  const leftAt = formatLeftAt(note.updatedAt);
  return (
    <section
      aria-label={EXHIBITOR_NOTE_HEADING}
      className="rounded-md border border-info/40 bg-info/5 px-3 py-2"
    >
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <MessageSquareText className="h-4 w-4 text-info" aria-hidden />
        {EXHIBITOR_NOTE_HEADING}
      </h3>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{note.note}</p>
      {notByDogOwner && (
        <p className="mt-1 text-xs text-muted-foreground">
          Left by the person who placed this form, not the dog&apos;s owner.
        </p>
      )}
      {leftAt && <p className="mt-1 text-xs text-muted-foreground">Left {leftAt}</p>}
    </section>
  );
}
