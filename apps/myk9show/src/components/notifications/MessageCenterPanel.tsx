import { Suspense, useCallback, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCheck, Inbox, MessageSquare, Plus, X } from 'lucide-react';
import { SlideOverPanel } from '@/components/panels/SlideOverPanel';
import { Button } from '@/components/ui/button';
import { useNotificationStore, type AlertEntry } from '@/store/notificationStore';
import { useAnnouncementStore } from '@/store/announcementStore';
import { useMessageStore } from '@/store/messageStore';
import { useShowStore } from '@/store/showStore';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useCanSendTargetedShowMessages } from '@/features/messages/hooks/useCanSendTargetedShowMessages';
import { acknowledgeAccountNotifications } from '@/services/notifications/accountNotificationAcks';
import { formatRelativeTime } from '@/lib/timeUtils';
import { PRIORITY_BORDER } from './notification-styles';
import { PriorityIcon } from './MessageCenterPriorityIcon';
import { MESSAGE_CENTER_TABS, pickOpenTab, type MessageCenterTab } from './messageCenterTabs';
import { AnnouncementItem } from '@/components/announcements/AnnouncementItem';
import { getAnnouncementAuthor } from '@/types/announcement-types';
import { usePanelModeFocus } from '@/components/panels/usePanelModeFocus';
import {
  filterAndSortAnnouncements,
  matchesQuery,
  type AnnouncementSort,
} from './announcementListControls';
import { AnnouncementListControlsBar } from './AnnouncementListControlsBar';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { EmptyPanelState } from './MessageCenterEmptyState';
import { useMyJudgedShows } from '@/features/messages/hooks/useMyJudgedShows';
import { readRouteShowId, selectComposeShows } from '@/features/messages/messageComposeShows';
import type {
  MessageShowDeliveryLane,
  MessageShowRecipientType,
} from '@/features/show-workbench/messageShow';

// Loaded when someone composes: this panel sits in the app shell, and the form need not.
const MessageCenterComposeForm = lazyWithRetry(() =>
  import('./MessageCenterComposeForm').then(m => ({ default: m.MessageCenterComposeForm }))
);

function NotificationItem({
  entry,
  onView,
  onDismiss,
}: {
  entry: AlertEntry;
  onView: (alert: AlertEntry, event: MouseEvent<HTMLAnchorElement>) => void;
  onDismiss: (alert: AlertEntry) => void;
}) {
  const { payload, read } = entry;

  return (
    <div
      className={`border-b border-border/50 border-l-[3px] p-3.5 transition-opacity ${PRIORITY_BORDER[payload.priority]} ${
        read ? 'opacity-50' : 'bg-muted/5'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <PriorityIcon priority={payload.priority} type={payload.type} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-tight">{payload.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{payload.body}</p>
          {Array.isArray(payload.data?.conflicts) && (
            <div className="mt-1 space-y-0.5">
              {(payload.data.conflicts as Array<{ className: string; dogsAhead: number }>).map(
                (conflict, i) => (
                  <p key={i} className="text-[11px] font-medium text-amber-500">
                    Also {conflict.dogsAhead} {conflict.dogsAhead === 1 ? 'dog' : 'dogs'} away in{' '}
                    {conflict.className}
                  </p>
                )
              )}
            </div>
          )}
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground">
              {formatRelativeTime(new Date(payload.timestamp))}
            </span>
            <div className="flex items-center gap-2">
              {!read && payload.actionUrl && (
                <a
                  href={payload.actionUrl}
                  onClick={event => onView(entry, event)}
                  className="rounded bg-orange-500/10 px-2 py-0.5 text-[11px] font-medium text-orange-500 hover:text-orange-400"
                >
                  View &rarr;
                </a>
              )}
              <button
                type="button"
                onClick={() => onDismiss(entry)}
                aria-label={`Dismiss notification ${payload.id}`}
                className="rounded p-0.5 text-muted-foreground/40 hover:bg-muted hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MessageCenterPanel() {
  const navigate = useNavigate();
  const location = useLocation();
  const isCenterOpen = useNotificationStore(s => s.isCenterOpen);
  const closeCenter = useNotificationStore(s => s.closeCenter);
  const composeRequest = useNotificationStore(s => s.composeRequest);
  const recentAlerts = useNotificationStore(s => s.recentAlerts);
  const notificationUnread = useNotificationStore(s => s.unreadCount);
  const markAllRead = useNotificationStore(s => s.markAllRead);
  const markRead = useNotificationStore(s => s.markRead);
  const dismissAlert = useNotificationStore(s => s.dismissAlert);

  const announcements = useAnnouncementStore(s => s.announcements);
  const announcementUnread = useAnnouncementStore(s => s.unreadCount);
  const annMarkRead = useAnnouncementStore(s => s.markRead);
  const annMarkAllRead = useAnnouncementStore(s => s.markAllRead);

  const threads = useMessageStore(s => s.threads);
  const messageUnread = useMessageStore(s => s.unreadCount);
  const messagesLoading = useMessageStore(s => s.isLoading);
  const messagesError = useMessageStore(s => s.error);
  const messageShowIds = useMessageStore(s => s.currentShowIds);
  const retryMessageSubscribe = useMessageStore(s => s.subscribe);
  const markThreadRead = useMessageStore(s => s.markThreadRead);

  const { user, userWithRoles, isSecretary, isAdmin, hasRole } = useAuthContext();
  const author = getAnnouncementAuthor(user, userWithRoles);
  const shows = useShowStore(s => s.shows);
  const showsLoading = useShowStore(s => s.isLoading);
  // null while closed; set on open to the first tab holding unread items (MYK9-1180).
  const [activeTab, setActiveTab] = useState<MessageCenterTab | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [messageQuery, setMessageQuery] = useState('');
  const [messageSort, setMessageSort] = useState<AnnouncementSort>('newest');
  const [isComposing, setIsComposing] = useState(false);
  const composeBarRef = useRef<HTMLDivElement>(null);
  const composeBodyRef = useRef<HTMLDivElement>(null);
  // Compose unmounts its button: focus the form going in, that button coming back.
  const composeReturnTarget = useCallback(
    () => composeBarRef.current?.querySelector<HTMLElement>('button'),
    []
  );
  usePanelModeFocus({
    mode: isComposing ? 'compose' : 'list',
    home: 'list',
    formRef: composeBodyRef,
    returnTarget: composeReturnTarget,
  });
  // A closed Message Center always reopens on the list, never mid-compose.
  if (!isCenterOpen && isComposing) setIsComposing(false);
  // "Email exhibitor…" opens the panel straight into compose, scoped to one person.
  if (isCenterOpen && composeRequest && !isComposing) setIsComposing(true);

  const isStaffDestination = isSecretary || isAdmin || hasRole('club_admin');
  const canPostShowWideMessage = author.isOfficial;
  const canSendTargetedShowMessages = useCanSendTargetedShowMessages();
  const canComposeShowMessage = canPostShowWideMessage || canSendTargetedShowMessages;
  const composeAllowedRecipients: MessageShowRecipientType[] = canComposeShowMessage
    ? ['all_show', ...(canSendTargetedShowMessages ? (['class', 'checked_in'] as const) : [])]
    : [];
  const composeShowWideDeliveryLane: MessageShowDeliveryLane = canPostShowWideMessage
    ? 'announcement'
    : 'targeted';
  // MYK9-641 / MYK9-722: only shows this person may post to, per role.
  const judged = useMyJudgedShows(isCenterOpen && canComposeShowMessage);
  const composeShows = selectComposeShows({
    shows,
    userWithRoles,
    hasRole,
    judgedShows: judged.shows,
  });
  const composeListPending =
    judged.status === 'unknown'
      ? "Still loading the shows you're judging…"
      : showsLoading && shows.length === 0
        ? 'Loading your shows…'
        : null;
  const composeEmptyMessage =
    judged.status === 'error'
      ? "Couldn't check the shows you're judging. Try again in a moment."
      : judged.status === 'unavailable'
        ? "The shows you're judging aren't on this device yet. Connect to the internet to load them."
        : 'There are no shows you can post to.';
  const tabUnread = {
    notifications: notificationUnread,
    showMessages: announcementUnread + messageUnread,
  };
  const totalUnread = tabUnread.notifications + tabUnread.showMessages;
  if (!isCenterOpen && activeTab !== null) setActiveTab(null);
  if (!isCenterOpen && (messageQuery !== '' || messageSort !== 'newest')) {
    setMessageQuery('');
    setMessageSort('newest');
  }
  if (isCenterOpen && activeTab === null) setActiveTab(pickOpenTab(tabUnread));
  const selectedTab = activeTab ?? pickOpenTab(tabUnread);

  function handleMarkAllRead() {
    acknowledgeAccountNotifications(
      recentAlerts.filter(alert => !alert.read),
      userWithRoles?.id ?? null
    );
    markAllRead();
    if (author.id) {
      void annMarkAllRead(author.id);
    }
    for (const thread of threads) {
      if ((thread.unread_count ?? 0) > 0) {
        markThreadRead(thread.id);
      }
    }
  }

  function handleThreadClick(threadId: string, showId: string) {
    const thread = threads.find(candidate => candidate.id === threadId);
    if (thread && (thread.unread_count ?? 0) > 0) {
      markThreadRead(thread.id);
    }
    closeCenter();
    navigate(isStaffDestination ? `/secretary/messages?showId=${showId}` : `/messages/${showId}`);
  }

  function handleRetryMessages() {
    void retryMessageSubscribe(messageShowIds);
  }

  // Compose is a mode of this one panel (MYK9-1088), never a dialog stacked on it.
  function handleOpenCompose() {
    setIsComposing(true);
  }

  function handleCloseCompose() {
    setIsComposing(false);
    if (composeRequest) useNotificationStore.setState({ composeRequest: null });
  }

  // Escape, the backdrop and the X all land here: while composing they step
  // back to the list first; a second press closes the Message Center.
  function handlePanelClose() {
    if (isComposing) handleCloseCompose();
    else closeCenter();
  }

  function handleOpenFullView() {
    closeCenter();
    navigate('/secretary/messages');
  }

  function renderNotificationsTab() {
    const filteredAlerts = unreadOnly ? recentAlerts.filter(alert => !alert.read) : recentAlerts;
    if (filteredAlerts.length === 0) {
      return (
        <EmptyPanelState
          icon={Inbox}
          title="No notifications yet"
          body={
            unreadOnly
              ? 'No unread notifications'
              : totalUnread > 0
                ? undefined
                : "You're all caught up"
          }
        />
      );
    }
    return (
      <div className="flex-1 overflow-y-auto">
        {filteredAlerts.map(entry => (
          <NotificationItem
            key={entry.payload.id}
            entry={entry}
            onView={(alert, event) => {
              acknowledgeAccountNotifications([alert], userWithRoles?.id ?? null);
              markRead(alert.payload.id);
              closeCenter();
              // Keep account-notice navigation inside the SPA so its read update
              // can finish before the browser unloads the current page.
              if (
                alert.payload.data?.accountNotificationUserId === userWithRoles?.id &&
                alert.payload.actionUrl?.startsWith('/') &&
                event.button === 0 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                event.preventDefault();
                navigate(alert.payload.actionUrl);
              }
            }}
            onDismiss={alert => {
              acknowledgeAccountNotifications([alert], userWithRoles?.id ?? null);
              dismissAlert(alert.payload.id);
            }}
          />
        ))}
      </div>
    );
  }

  function renderShowMessagesTab() {
    const filteredAnnouncements = filterAndSortAnnouncements(announcements, {
      query: messageQuery,
      sort: messageSort,
      unreadOnly,
    });
    const visibleThreads = threads.filter(
      thread =>
        (!unreadOnly || (thread.unread_count ?? 0) > 0) &&
        matchesQuery(messageQuery, thread.show_name, thread.last_message_preview)
    );
    const isFiltering = messageQuery.trim() !== '';
    const hasShowMessages = filteredAnnouncements.length > 0 || visibleThreads.length > 0;

    return (
      <div className="flex-1 overflow-y-auto">
        {(announcements.length > 0 || isFiltering) && (
          <AnnouncementListControlsBar
            query={messageQuery}
            sort={messageSort}
            onQueryChange={setMessageQuery}
            onSortChange={setMessageSort}
          />
        )}
        {/* A search that empties a loaded list is "no match", not loading or an error. */}
        {!hasShowMessages && isFiltering && (announcements.length > 0 || threads.length > 0) ? (
          <EmptyPanelState icon={MessageSquare} title="No announcements match" />
        ) : messagesLoading && !hasShowMessages ? (
          <div className="p-6 text-sm text-muted-foreground">Loading messages...</div>
        ) : messagesError && !hasShowMessages ? (
          <div className="space-y-3 p-6">
            <p className="text-sm text-destructive">Couldn't load messages.</p>
            <Button variant="outline" size="sm" onClick={handleRetryMessages}>
              Try again
            </Button>
          </div>
        ) : !hasShowMessages ? (
          <EmptyPanelState
            icon={MessageSquare}
            title="No show messages yet"
            body={
              unreadOnly
                ? 'No unread show messages'
                : 'Show-wide updates and direct messages will appear here.'
            }
          />
        ) : (
          <>
            {messagesError && (
              <div className="flex items-center justify-between gap-3 border-b border-border/50 p-3">
                <p className="text-sm text-destructive">Couldn't load all messages.</p>
                <Button variant="outline" size="sm" onClick={handleRetryMessages}>
                  Try again
                </Button>
              </div>
            )}
            {filteredAnnouncements.map(announcement => (
              <AnnouncementItem
                key={announcement.id}
                announcement={announcement}
                onMarkRead={id => {
                  if (author.id) void annMarkRead(id, author.id);
                }}
              />
            ))}
            {visibleThreads.map(thread => (
              <button
                key={thread.id}
                type="button"
                onClick={() => handleThreadClick(thread.id, thread.show_id)}
                className="flex w-full items-start gap-3 border-b border-border/50 px-4 py-3 text-left hover:bg-muted/40"
              >
                <MessageSquare className="mt-0.5 h-4 w-4 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {thread.show_name ?? 'Show message'}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {thread.last_message_preview ?? thread.participant_name ?? 'Open conversation'}
                  </span>
                </span>
                {(thread.unread_count ?? 0) > 0 && (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                    {thread.unread_count}
                  </span>
                )}
              </button>
            ))}
          </>
        )}
      </div>
    );
  }

  if (!isCenterOpen) return null;

  const unreadHeaderProps =
    totalUnread > 0
      ? {
          subtitle: `${totalUnread} unread`,
          headerActions: (
            <Button variant="ghost" size="sm" onClick={handleMarkAllRead}>
              <CheckCheck className="mr-1.5 h-4 w-4" />
              Mark all read
            </Button>
          ),
        }
      : {};

  return (
    <SlideOverPanel
      open={isCenterOpen}
      onClose={handlePanelClose}
      title={isComposing ? 'Compose show message' : 'Message Center'}
      side="right"
      size="sm"
      // Composing widens the panel from md up; below md it is full width anyway.
      className={isComposing ? 'md:max-w-2xl' : ''}
      {...(isComposing ? { showBackButton: true, onBack: handleCloseCompose } : unreadHeaderProps)}
    >
      {isComposing ? (
        <div ref={composeBodyRef} tabIndex={-1} className="outline-none">
          <Suspense
            fallback={
              <p data-testid="compose-loading" className="p-3 text-sm text-muted-foreground">
                Loading
              </p>
            }
          >
            <MessageCenterComposeForm
              onSent={handleCloseCompose}
              options={composeShows}
              routeShowId={readRouteShowId(location.pathname, location.search)}
              pendingMessage={composeListPending}
              emptyMessage={composeEmptyMessage}
              manageRecipients={composeAllowedRecipients}
              manageShowWideLane={composeShowWideDeliveryLane}
              composeRequest={composeRequest}
            />
          </Suspense>
        </div>
      ) : (
        <>
          {canComposeShowMessage && (
            <div ref={composeBarRef} className="flex gap-2 border-b border-border/50 p-3">
              <Button variant="default" size="sm" className="flex-1" onClick={handleOpenCompose}>
                <Plus className="mr-1.5 h-4 w-4" />
                Compose
              </Button>
              {isStaffDestination && (
                <Button variant="outline" size="sm" onClick={handleOpenFullView}>
                  Open full view
                </Button>
              )}
            </div>
          )}
          <div className="flex border-b border-border/50 px-4" role="tablist">
            {MESSAGE_CENTER_TABS.map(tab => {
              const count = tabUnread[tab.key];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selectedTab === tab.key}
                  aria-label={count > 0 ? `${tab.label}, ${count} unread` : undefined}
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium ${
                    selectedTab === tab.key
                      ? 'border-b-2 border-orange-500 text-orange-500'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <tab.icon className="h-3 w-3" />
                  {tab.label}
                  {count > 0 && <span aria-hidden="true">({count})</span>}
                </button>
              );
            })}
            <div className="flex-1" />
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={event => setUnreadOnly(event.target.checked)}
                aria-label="Unread only"
                className="h-3 w-3 rounded border-border"
              />
              Unread only
            </label>
          </div>
          {selectedTab === 'notifications' && renderNotificationsTab()}
          {selectedTab === 'showMessages' && renderShowMessagesTab()}
        </>
      )}
    </SlideOverPanel>
  );
}
