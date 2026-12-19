// Raw DB row shapes for tables not yet in the generated Supabase types

export interface DbMessage {
  id: string;
  show_id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  group_label: string | null;
  read_at: string | null;
  created_at: string;
}

export interface DbThread {
  id: string;
  show_id: string;
  participant_id: string;
  last_message_at: string;
  created_at: string;
}

export interface DbPerson {
  auth_user_id: string;
  first_name: string;
  last_name: string;
}

import type { MessageThread, Message } from '@/features/messages/types';

export interface MessageState {
  threads: MessageThread[];
  messagesByThread: Record<string, Message[]>;
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  currentShowIds: string[];
  currentUserId: string | null;
  /** Unsubscribe functions for the user signal topic and the staff topics. */
  channels: Array<() => void>;
  /** Shows whose threads this user may read as staff; each gets a `message-staff` topic. */
  staffShowIds: string[];
  /** The show whose /messages page is open: always subscribed, so its replies arrive live. */
  routeShowId: string | null;
  _subscribing: boolean;
  setCurrentUserId: (userId: string) => void;
  subscribe: (showIds: string[]) => Promise<void>;
  setStaffShowIds: (showIds: string[]) => void;
  setRouteShowId: (showId: string | null, alreadyRead?: boolean) => Promise<void>;
  unsubscribe: () => void;
  fetchThreads: (showId: string, isCurrent?: () => boolean) => Promise<boolean>;
  /** Reads several shows in batched requests; `accept` filters shows no longer wanted. */
  fetchShows: (
    showIds: readonly string[],
    isCurrent?: () => boolean,
    accept?: (showId: string) => boolean,
    /** `screen` when a page waits on the read; defaults to `background` (the preload). */
    lane?: 'screen' | 'background'
  ) => Promise<boolean>;
  fetchMessages: (threadId: string) => Promise<void>;
  addMessage: (message: Message) => void;
  markThreadRead: (threadId: string) => void;
  sendMessage: (threadId: string, showId: string, body: string) => Promise<void>;
  getOrCreateThread: (showId: string, participantId: string) => Promise<MessageThread | null>;
  recalculateUnread: () => void;
  reset: () => void;
}

export const initialState = {
  threads: [] as MessageThread[],
  messagesByThread: {} as Record<string, Message[]>,
  unreadCount: 0,
  isLoading: false,
  error: null as string | null,
  currentShowIds: [] as string[],
  currentUserId: null as string | null,
  channels: [] as Array<() => void>,
  staffShowIds: [] as string[],
  routeShowId: null as string | null,
  _subscribing: false as boolean,
};
