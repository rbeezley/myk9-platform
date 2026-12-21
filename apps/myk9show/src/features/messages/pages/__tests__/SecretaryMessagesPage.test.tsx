import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SecretaryMessagesPage from '../SecretaryMessagesPage';
import { useNotificationStore } from '@/store/notificationStore';

const baseStoreState = {
  threads: [
    {
      id: 'thread-1',
      show_id: 'show-1',
      participant_id: 'user-1',
      last_message_at: '2026-04-01T10:00:00Z',
      created_at: '2026-04-01T09:00:00Z',
      participant_name: 'Alice Handler',
      participant_role: 'Exhibitor',
      unread_count: 2,
      last_message_preview: 'Can I switch my run?',
    },
    {
      id: 'thread-2',
      show_id: 'show-2',
      participant_id: 'user-2',
      last_message_at: '2026-04-02T10:00:00Z',
      created_at: '2026-04-02T09:00:00Z',
      participant_name: 'Bob Handler',
      participant_role: 'Exhibitor',
      unread_count: 0,
      last_message_preview: 'Thanks!',
    },
  ],
  messagesByThread: {},
  unreadCount: 2,
  isLoading: false,
  currentUserId: 'secretary-1',
  error: null as string | null,
  currentShowIds: ['show-1', 'show-2'],
  channels: [],
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  fetchMessages: vi.fn(),
  sendMessage: vi.fn(),
  markThreadRead: vi.fn(),
  setCurrentUserId: vi.fn(),
  getOrCreateThread: vi.fn(),
  addMessage: vi.fn(),
  recalculateUnread: vi.fn(),
  fetchThreads: vi.fn(),
  reset: vi.fn(),
};

const buildState = (overrides: Partial<typeof baseStoreState> = {}) => ({
  ...baseStoreState,
  ...overrides,
});

let mockStoreState = baseStoreState;

vi.mock('@/store/messageStore', () => ({
  useMessageStore: vi.fn((selector: (state: typeof mockStoreState) => unknown) =>
    selector ? selector(mockStoreState) : mockStoreState
  ),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'secretary-1' },
    isSecretary: true,
    isAdmin: false,
    loading: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    signInWithGoogle: vi.fn(),
    resetPassword: vi.fn(),
    updatePassword: vi.fn(),
    updateProfile: vi.fn(),
  }),
}));

vi.mock('@/hooks/mutations/useMessageMutations', () => ({
  useMessageMutations: () => ({
    sendMessage: vi.fn(),
    markThreadRead: vi.fn(),
    getOrCreateThread: vi.fn(),
    sendTargetedMessage: vi.fn(),
    isSending: false,
  }),
}));

vi.mock('@/features/show-workbench/workbenchAnnouncementPost', () => ({
  useWorkbenchAnnouncementPost: () => ({
    postAnnouncement: vi.fn(),
  }),
}));

vi.mock('@/features/email-delivery-history', () => ({
  EmailDeliveryHistory: ({ showId }: { showId: string | null }) => (
    <div data-testid="email-delivery-history">History for {showId ?? 'no show'}</div>
  ),
}));

// The page scopes the show filter to clubs this user is secretary/admin for (F24), so
// the fixture now carries `clubId` and a matching role scope. Before that filter the
// store's shows were used raw, which is how other clubs' show names reached the filter.
vi.mock('@/store/showStore', () => ({
  useShowStore: (
    selector: (state: { shows: Array<{ id: string; name: string; clubId: string }> }) => unknown
  ) =>
    selector({
      shows: [
        { id: 'show-1', name: 'Spring Trial', clubId: 'club-1' },
        { id: 'show-2', name: 'Summer Trial', clubId: 'club-1' },
        // Another club's show, as the global store really does carry (loaded for
        // public browsing). This is the row F24 was about.
        { id: 'show-9', name: 'Rival Club Open', clubId: 'club-9' },
      ],
    }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: {
      scopes: [{ scopeType: 'club', scopeId: 'club-1', roleId: 'secretary' }],
    },
    hasRole: (role: string) => role === 'secretary',
  }),
}));

vi.mock('@/lib/supabase-client', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      then: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
    }),
  },
}));

function LocationProbe() {
  const { search } = useLocation();
  return <div data-testid="location">{search}</div>;
}

function renderAtUrl(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/secretary/messages" element={<SecretaryMessagesPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('SecretaryMessagesPage — all-shows mode', () => {
  beforeEach(() => {
    mockStoreState = baseStoreState;
    baseStoreState.subscribe = vi.fn();
  });

  it('widens the message store subscription to ALL managed shows on mount', () => {
    // Regression test for the audit-route-liveness trap: the App-level
    // useMessageSubscription only covers exhibitorShowIds ∪ {selectedShowId},
    // which is narrower than what the "All shows" filter promises. The page
    // must subscribe its own union, otherwise the filter UI shows phantom
    // empty states for shows that were never fetched.
    renderAtUrl('/secretary/messages');
    expect(baseStoreState.subscribe).toHaveBeenCalledWith(
      expect.arrayContaining(['show-1', 'show-2'])
    );
  });

  it('does not name another club’s show in the filter', async () => {
    // F24: the filter was built straight from the global show store, which holds every
    // show the app has loaded — so a Heartland-only secretary saw MYK9-109 Load Shows
    // 1–3 by name. Message CONTENT was never exposed (RLS scopes reads to the show's
    // club, proven by supabase/tests/show_message_tenant_isolation_test.sql), but the
    // existence and names of other clubs' shows did leak.
    renderAtUrl('/secretary/messages');

    expect(screen.queryByText('Rival Club Open')).toBeNull();
    const body = document.body.textContent ?? '';
    expect(body).not.toContain('Rival Club Open');
  });

  it('does not subscribe to another club’s show', () => {
    // The page asked the server for threads on shows it cannot read. Harmless thanks to
    // RLS, but it is a request that should never be made.
    renderAtUrl('/secretary/messages');

    const subscribedIds = (baseStoreState.subscribe as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as string[];
    expect(subscribedIds).toEqual(expect.arrayContaining(['show-1', 'show-2']));
    expect(subscribedIds).not.toContain('show-9');
  });

  it('renders all threads across shows when no ?showId= filter is set', () => {
    renderAtUrl('/secretary/messages');
    expect(screen.getByText('Alice Handler')).toBeInTheDocument();
    expect(screen.getByText('Bob Handler')).toBeInTheDocument();
  });

  it('defaults to no Show filter chip active (all shows)', () => {
    renderAtUrl('/secretary/messages');
    expect(screen.queryByRole('button', { name: /^Show:/ })).not.toBeInTheDocument();
  });

  it('titles the page Messages, for the Inbox and the email view alike', () => {
    renderAtUrl('/secretary/messages');
    expect(screen.getByRole('heading', { level: 1, name: 'Messages' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /sent messages/i })).not.toBeInTheDocument();
  });

  it('does not expose compose because Message Center owns communication creation', () => {
    renderAtUrl('/secretary/messages');
    expect(screen.queryByRole('button', { name: /message show/i })).not.toBeInTheDocument();
  });
});

describe('SecretaryMessagesPage — filtered mode', () => {
  beforeEach(() => {
    mockStoreState = baseStoreState;
  });

  it('reads ?showId= from the URL and narrows the thread list', () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    expect(screen.getByText('Alice Handler')).toBeInTheDocument();
    expect(screen.queryByText('Bob Handler')).not.toBeInTheDocument();
  });

  it('selects a valid ?threadId= from the URL', async () => {
    const fetchMessages = vi.fn().mockResolvedValue(undefined);
    const markThreadRead = vi.fn();
    mockStoreState = buildState({ fetchMessages, markThreadRead });

    renderAtUrl('/secretary/messages?showId=show-1&threadId=thread-1');

    await waitFor(() => {
      expect(fetchMessages).toHaveBeenCalledWith('thread-1');
    });
  });

  it('does not expose compose when a specific show is selected', () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    expect(screen.queryByRole('button', { name: /message show/i })).not.toBeInTheDocument();
  });

  it('shows a "no messages in [show]" empty state with Clear filter affordance', () => {
    renderAtUrl('/secretary/messages?showId=show-999');
    expect(screen.getByText(/no messages in/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear filter/i })).toBeInTheDocument();
  });

  it('states what is listed in a sentence and "Show all conversations" clears show and search', async () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    expect(screen.getByRole('status')).toHaveTextContent(/^Showing 1 of 2 conversations/);
    await userEvent.click(screen.getByRole('button', { name: 'Show all conversations' }));
    expect(screen.getByText('Alice Handler')).toBeInTheDocument();
    expect(screen.getByText('Bob Handler')).toBeInTheDocument();
  });

  it('changing the filter updates the URL via ?showId=', async () => {
    renderAtUrl('/secretary/messages');
    await userEvent.click(screen.getByRole('combobox', { name: 'Show' }));
    await userEvent.click(await screen.findByRole('option', { name: /Summer Trial/ }));
    // After change, only Bob's thread is visible
    expect(screen.queryByText('Alice Handler')).not.toBeInTheDocument();
    expect(screen.getByText('Bob Handler')).toBeInTheDocument();
  });

  it('Clear filter button returns to all-shows view', () => {
    renderAtUrl('/secretary/messages?showId=show-999');
    fireEvent.click(screen.getByRole('button', { name: /clear filter/i }));
    expect(screen.getByText('Alice Handler')).toBeInTheDocument();
    expect(screen.getByText('Bob Handler')).toBeInTheDocument();
  });

  it('switches to the full-width email delivery mode without changing the show scope', async () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    await userEvent.click(screen.getByRole('combobox', { name: 'View: Communication view' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Email delivery status' }));

    expect(screen.getByRole('combobox', { name: 'View: Communication view' })).toHaveTextContent(
      'Email delivery status'
    );
    expect(screen.getByTestId('email-delivery-history')).toHaveTextContent('History for show-1');
  });

  it('labels the view switcher "View" and the show filter "Show" so no two controls share a label', () => {
    renderAtUrl('/secretary/messages');
    expect(screen.getByRole('combobox', { name: 'View: Communication view' })).toBeInTheDocument();
    expect(screen.getByText('View:')).toBeInTheDocument();
    expect(screen.getAllByText('Show:')).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: /^Show\b(?!:)/ })).toHaveTextContent('Any show');
  });

  it('Email delivery with no show chosen says how to see scheduled emails', async () => {
    renderAtUrl('/secretary/messages');
    await userEvent.click(screen.getByRole('combobox', { name: 'View: Communication view' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Email delivery status' }));
    expect(screen.getByText('Choose a show to see its scheduled emails')).toBeInTheDocument();
  });

  it('Email delivery with a show chosen drops the scheduled-emails hint', async () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    await userEvent.click(screen.getByRole('combobox', { name: 'View: Communication view' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Email delivery status' }));
    expect(screen.queryByText('Choose a show to see its scheduled emails')).not.toBeInTheDocument();
  });

  it('Email delivery keeps the scheduled settings in a slide-out panel, closed until asked', async () => {
    renderAtUrl('/secretary/messages?showId=show-1&view=email');
    expect(screen.queryByRole('heading', { name: 'Scheduled emails' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Scheduled email settings' }));
    expect(await screen.findByRole('heading', { name: 'Scheduled emails' })).toBeInTheDocument();
  });

  it('the ?section=scheduled link opens Email delivery with the panel open', async () => {
    renderAtUrl('/secretary/messages?showId=show-1&section=scheduled');
    expect(await screen.findByRole('heading', { name: 'Scheduled emails' })).toBeInTheDocument();
    expect(screen.getByTestId('email-delivery-history')).toBeInTheDocument();
  });

  it('the #scheduled-emails recovery link opens the panel', async () => {
    renderAtUrl('/secretary/messages?showId=show-1&view=email#scheduled-emails');
    expect(await screen.findByRole('heading', { name: 'Scheduled emails' })).toBeInTheDocument();
  });

  it('closing the panel opened by ?section=scheduled stays on Email delivery', async () => {
    renderAtUrl('/secretary/messages?showId=show-1&section=scheduled');
    await screen.findByRole('heading', { name: 'Scheduled emails' });

    await userEvent.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Scheduled emails' })).not.toBeInTheDocument()
    );
    expect(screen.getByTestId('email-delivery-history')).toBeInTheDocument();
  });

  it('closing the panel opened by the #scheduled-emails link clears the hash, so the link works again', async () => {
    function Where() {
      const { hash } = useLocation();
      return <p data-testid="where">{hash || 'no-hash'}</p>;
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/secretary/messages?showId=show-1&view=email#scheduled-emails']}
        >
          <Where />
          <Routes>
            <Route path="/secretary/messages" element={<SecretaryMessagesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByRole('heading', { name: 'Scheduled emails' });
    expect(screen.getByTestId('where')).toHaveTextContent('#scheduled-emails');

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('no-hash'));
  });

  it('search narrows the thread list by participant name', async () => {
    renderAtUrl('/secretary/messages');
    await userEvent.type(screen.getByPlaceholderText('Search conversations...'), 'Bob');
    expect(screen.queryByText('Alice Handler')).not.toBeInTheDocument();
    expect(screen.getByText('Bob Handler')).toBeInTheDocument();
  });

  it('the Inbox view count matches the visible thread count', () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    expect(screen.getByRole('combobox', { name: 'View: Communication view' })).toHaveTextContent(
      'Inbox (1)'
    );
  });
});

describe('SecretaryMessagesPage — ?compose=1 from Message exhibitors (MYK9-3054)', () => {
  beforeEach(() => {
    mockStoreState = baseStoreState;
    useNotificationStore.setState({ isCenterOpen: false, composeRequest: null });
  });

  it('opens the Message Center composer on the show, then drops the one-shot param', async () => {
    renderAtUrl('/secretary/messages?showId=show-1&compose=1');
    await waitFor(() =>
      expect(useNotificationStore.getState().composeRequest).toEqual({ showId: 'show-1' })
    );
    expect(useNotificationStore.getState().isCenterOpen).toBe(true);
    expect(screen.getByTestId('location')).toHaveTextContent('?showId=show-1');
    expect(screen.getByTestId('location')).not.toHaveTextContent('compose');
  });

  it('does not open the composer for the plain history link', () => {
    renderAtUrl('/secretary/messages?showId=show-1');
    expect(useNotificationStore.getState().composeRequest).toBeNull();
    expect(useNotificationStore.getState().isCenterOpen).toBe(false);
  });
});

describe('SecretaryMessagesPage — error state', () => {
  it('renders an error block with retry when message store reports an error', () => {
    mockStoreState = buildState({ error: 'Network error fetching threads' });
    renderAtUrl('/secretary/messages');
    expect(screen.getByText(/couldn't load messages/i)).toBeInTheDocument();
    expect(screen.getByText(/network error fetching threads/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
