import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Lock, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  useMarkSupportTicketMessagesRead,
  usePostSupportTicketMessage,
  useSupportTicketMessages,
} from './useSupportTickets';

interface SupportTicketThreadProps {
  ticketId: string;
  currentUserId: string;
  isOperator?: boolean;
}

export function SupportTicketThread({
  ticketId,
  currentUserId,
  isOperator = false,
}: SupportTicketThreadProps) {
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const isNote = isOperator && mode === 'note';
  // INTENT: A note and a reply are separate drafts. Switching from Private note to
  // Reply must never carry the note's text into the box that emails the owner.
  const [drafts, setDrafts] = useState({ reply: '', note: '' });
  const draftKey = isNote ? 'note' : 'reply';
  const reply = drafts[draftKey];
  const setReply = (value: string) => setDrafts(current => ({ ...current, [draftKey]: value }));
  const messages = useSupportTicketMessages(ticketId);
  // INTENT: The database already hides notes from the ticket owner. This filter is
  // the second lock, for an operator who opens their own ticket on /support.
  const visibleMessages = useMemo(
    () => (isOperator ? messages.data : messages.data?.filter(message => !message.isPrivateNote)),
    [isOperator, messages.data]
  );
  const { mutate: markMessagesRead, error: markReadError } = useMarkSupportTicketMessagesRead(
    ticketId,
    currentUserId
  );
  const postMessage = usePostSupportTicketMessage(ticketId);
  const threadError = messages.error ?? postMessage.error ?? markReadError;

  useEffect(() => {
    if (visibleMessages?.some(message => message.senderId !== currentUserId && !message.readAt)) {
      markMessagesRead();
    }
  }, [currentUserId, markMessagesRead, visibleMessages]);

  const submitReply = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = reply.trim();
    if (!trimmed) return;
    postMessage.mutate(
      {
        ticketId,
        senderId: currentUserId,
        body: trimmed,
        isFromOperator: isOperator,
        ...(isNote ? { isPrivateNote: true } : {}),
      },
      { onSuccess: () => setReply('') }
    );
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {messages.isLoading && (
          <div className="space-y-2 animate-pulse">
            <div className="h-10 rounded-lg bg-muted" />
            <div className="h-10 w-3/4 rounded-lg bg-muted" />
          </div>
        )}

        {visibleMessages?.map(message => {
          if (message.isPrivateNote) {
            return (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] select-text whitespace-pre-wrap break-words rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-100">
                  <span className="mb-1 flex items-center gap-1 text-xs font-medium">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Private note, not sent
                  </span>
                  {message.body}
                </div>
              </div>
            );
          }
          const mine = message.senderId === currentUserId;
          return (
            <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={
                  mine
                    ? 'max-w-[85%] select-text whitespace-pre-wrap break-words rounded-xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground'
                    : 'max-w-[85%] select-text whitespace-pre-wrap break-words rounded-xl rounded-bl-sm bg-muted px-3 py-2 text-sm'
                }
              >
                {message.body}
              </div>
            </div>
          );
        })}
      </div>

      {threadError && (
        <Alert variant="destructive">
          <AlertDescription>
            {threadError instanceof Error
              ? threadError.message
              : 'Could not update the ticket thread.'}
          </AlertDescription>
        </Alert>
      )}

      {isOperator && (
        <div role="group" aria-label="What to write" className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === 'reply' ? 'default' : 'outline'}
            aria-pressed={mode === 'reply'}
            onClick={() => setMode('reply')}
          >
            Reply
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'note' ? 'default' : 'outline'}
            aria-pressed={mode === 'note'}
            onClick={() => setMode('note')}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Private note
          </Button>
        </div>
      )}

      {isNote && (
        <p className="text-xs text-muted-foreground">
          Only support sees this note. It is not emailed and does not change the ticket status.
        </p>
      )}

      <form onSubmit={submitReply} className="flex items-end gap-2">
        <Textarea
          aria-label={isNote ? 'Private note on support ticket' : 'Reply to support ticket'}
          value={reply}
          onChange={event => setReply(event.target.value)}
          placeholder={isNote ? 'Private note' : 'Reply'}
          rows={4}
          className={
            isNote
              ? 'min-h-24 flex-1 resize-y border border-dashed border-amber-400 bg-amber-50 px-3 py-2.5 text-sm shadow-none focus-visible:ring-ring dark:border-amber-500/60 dark:bg-amber-950/40'
              : 'min-h-24 flex-1 resize-y border-0 bg-muted px-3 py-2.5 text-sm shadow-none focus-visible:ring-ring'
          }
        />
        <Button
          type="submit"
          size="icon"
          aria-label={isNote ? 'Save private note' : 'Send reply'}
          disabled={!reply.trim() || postMessage.isPending}
        >
          {isNote ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
    </div>
  );
}
