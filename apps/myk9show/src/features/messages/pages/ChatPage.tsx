import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useMessageStore } from '@/store/messageStore';
import { useMessageMutations } from '@/hooks/mutations/useMessageMutations';
import { MessageBubble } from '@/features/messages/components/MessageBubble';
import { MessageInput } from '@/features/messages/components/MessageInput';
import { Button } from '@/components/ui/button';
import { MessageSquare } from 'lucide-react';

export default function ChatPage() {
  const { showId } = useParams<{ showId: string }>();
  const auth = useAuth();
  const user = auth.user;
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const threads = useMessageStore(s => s.threads);
  const messagesByThread = useMessageStore(s => s.messagesByThread);
  const isLoading = useMessageStore(s => s.isLoading);
  const fetchThreads = useMessageStore(s => s.fetchThreads);
  const fetchMessages = useMessageStore(s => s.fetchMessages);
  const getOrCreateThread = useMessageStore(s => s.getOrCreateThread);
  const storeMarkThreadRead = useMessageStore(s => s.markThreadRead);

  // Subscribe this route's show so a secretary reply arrives live: the app-level scope (entered
  // today / Mission Control) can leave it out, and live signals for unsubscribed shows are dropped.
  const setRouteShowId = useMessageStore(s => s.setRouteShowId);
  const { sendMessage, isSending } = useMessageMutations();

  const thread = threads.find(t => t.show_id === showId && t.participant_id === user?.id);
  const messages = thread ? messagesByThread[thread.id] || [] : [];
  const [isComposingFirstMessage, setIsComposingFirstMessage] = useState(false);
  const [startThreadError, setStartThreadError] = useState('');

  // Cold-load hydration: a push-notification tap can deep-link here before the
  // app-level message subscription has fetched this show's threads (it only
  // tracks entered-today / Mission-Control shows, not the route param). Fetch on
  // mount so the secretary thread renders instead of the "Start a conversation"
  // empty state. The flag is set only after the fetch settles so the empty state
  // is gated until hydration is attempted (see render guard below).
  const [threadsHydrated, setThreadsHydrated] = useState(false);
  useEffect(() => {
    if (!showId || !user?.id) return;
    let active = true;
    // Subscribe this show for live replies only after the screen read, marked as already read so
    // the subscription adds no second read; a secretary reply then arrives without a reload.
    fetchThreads(showId).then(
      read => {
        if (!active) return;
        setRouteShowId(showId, read);
        setThreadsHydrated(true);
      },
      () => {
        if (!active) return;
        setRouteShowId(showId);
        setThreadsHydrated(true);
      }
    );
    return () => {
      active = false;
      setRouteShowId(null);
    };
  }, [showId, user?.id, fetchThreads, setRouteShowId]);

  useEffect(() => {
    if (thread?.id) {
      fetchMessages(thread.id).then(() => {
        storeMarkThreadRead(thread.id!);
      });
    }
  }, [thread?.id, fetchMessages, storeMarkThreadRead]);

  // A reply that arrives while the conversation is open is read the moment it shows.
  const unreadFromOthers = messages.filter(
    m => m.read_at === null && m.sender_id !== user?.id
  ).length;
  useEffect(() => {
    if (thread?.id && unreadFromOthers > 0) storeMarkThreadRead(thread.id);
  }, [thread?.id, unreadFromOthers, storeMarkThreadRead]);

  useEffect(() => {
    if (messagesEndRef.current?.scrollIntoView) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length]);

  const handleSend = async (body: string) => {
    if (!showId || !user?.id) return;
    setStartThreadError('');

    let threadId = thread?.id;
    if (!threadId) {
      try {
        const newThread = await getOrCreateThread(showId, user.id);
        if (!newThread) {
          setStartThreadError("We couldn't start that message. Try again.");
          return;
        }
        threadId = newThread.id;
      } catch {
        setStartThreadError("We couldn't start that message. Try again.");
        return;
      }
    }

    await sendMessage(threadId, showId, body);
  };

  const handleStartMessage = () => {
    setStartThreadError('');
    setIsComposingFirstMessage(true);
  };

  // Show loading while the store is fetching OR while a cold-load deep-link is
  // still hydrating this show's threads — but never when a thread is already
  // present, so warm navigation renders immediately.
  if (isLoading || (!thread && !threadsHydrated)) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-pulse text-muted-foreground">Loading messages...</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="border-b px-4 py-3">
        <h1 className="text-lg font-semibold">Messages</h1>
        <p className="text-sm text-muted-foreground">Chat with the show secretary</p>
      </div>

      {!thread ? (
        <section className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
          <MessageSquare className="mb-4 h-10 w-10 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-xl font-semibold">Message the show secretary</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Ask a question about this show and the secretary will see it in the existing Message
            Center.
          </p>
          {startThreadError ? (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {startThreadError}
            </p>
          ) : null}
          {isComposingFirstMessage ? (
            <div className="mt-6 w-full max-w-xl text-left">
              <MessageInput onSend={handleSend} disabled={isSending} />
            </div>
          ) : (
            <Button className="mt-6" onClick={handleStartMessage}>
              Start message
            </Button>
          )}
        </section>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No messages yet. Send the first note below.
              </p>
            ) : (
              messages.map(msg => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isOwnMessage={msg.sender_id === user?.id}
                />
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <MessageInput onSend={handleSend} disabled={isSending} />
        </>
      )}
    </div>
  );
}
