import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { MessageCenterPanel } from '../MessageCenterPanel';
import { useNotificationStore } from '@/store/notificationStore';
import { DEFAULT_PREFERENCES } from '@myk9/notifications';
import type { NotificationPayload } from '@myk9/notifications';
import { acknowledgeAccountNotifications } from '@/services/notifications/accountNotificationAcks';
import { buildAccountNotificationPayload } from '@/hooks/useAccountNotifications.helpers';

const navigateMock = vi.fn();
const judgeReads = vi.hoisted(() => ({
  getActiveJudgeAssignmentShows: vi.fn(),
  subscribeToJudgeAssignmentChanges: vi.fn(() => () => {}),
}));

vi.mock('@/services/database/judges', () => judgeReads);

vi.mock('@/services/notifications/accountNotificationAcks', () => ({
  acknowledgeAccountNotifications: vi.fn(),
}));

vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({
    status: { tablesStatus: { judge_assignments: 'success' } },
    syncTable: vi.fn(),
  }),
}));
const { classOptionsHookMock } = vi.hoisted(() => ({
  classOptionsHookMock: vi.fn(
    (
      _showId?: string | null,
      _options?: { enabled?: boolean }
    ): { data: unknown[] | undefined; isError?: boolean; refetch?: () => void } => ({
      data: [],
    })
  ),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/store/announcementStore', async () => {
  const { create } = await import('zustand');
  const useAnnouncementStore = create<Record<string, unknown>>()(() => ({
    announcements: [],
    unreadCount: 0,
    currentShowIds: [],
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  }));
  return { useAnnouncementStore };
});

vi.mock('@/store/messageStore', async () => {
  const { create } = await import('zustand');
  const useMessageStore = create<Record<string, unknown>>()(() => ({
    threads: [],
    unreadCount: 0,
    isLoading: false,
    error: null,
    currentShowIds: [],
    subscribe: vi.fn(),
    markThreadRead: vi.fn(),
  }));
  return { useMessageStore };
});

vi.mock('@/store/showStore', async () => {
  const { create } = await import('zustand');
  const useShowStore = create<Record<string, unknown>>()(() => ({
    shows: [
      { id: 'show-1', name: 'Spring Trial', clubId: 'club-1' },
      { id: 'show-2', name: 'Summer Trial', clubId: 'club-1' },
    ],
  }));
  return { useShowStore };
});

vi.mock('@/features/show-workbench/MessageShowComposer', () => ({
  MessageShowComposer: ({
    showId,
    allowedRecipients,
    showWideDeliveryLane,
    onSent,
  }: {
    onSent?: () => void;
    showId: string;
    allowedRecipients?: string[];
    showWideDeliveryLane?: string;
  }) => (
    <div
      data-testid="message-show-composer"
      data-allowed-recipients={allowedRecipients?.join(',') ?? ''}
      data-show-wide-lane={showWideDeliveryLane ?? ''}
    >
      Composer for {showId}
      <button type="button" onClick={onSent}>
        Mock send
      </button>
    </div>
  ),
}));

vi.mock('@/features/messages/hooks/useMessageShowClassOptions', () => ({
  useMessageShowClassOptions: (...args: unknown[]) =>
    classOptionsHookMock(args[0] as string | null | undefined, args[1] as { enabled?: boolean }),
}));

// A club-scoped secretary grant: the composer offers only that club's shows (MYK9-641).
const SECRETARY_SCOPES = [{ scopeType: 'club', scopeId: 'club-1', roleId: 'secretary' }];

let authContext: Record<string, unknown> = {
  user: { id: 'user-1', email: 'test@test.com' },
  userWithRoles: { id: 'user-1', roles: ['exhibitor'], scopes: [], user_metadata: {} },
  isSecretary: false,
  isAdmin: false,
  hasRole: () => false,
};

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => authContext,
}));

vi.mock('@/components/announcements/AnnouncementItem', () => ({
  AnnouncementItem: ({ announcement }: { announcement: { title: string } }) => (
    <div data-testid="announcement-item">{announcement.title}</div>
  ),
}));

function makePayload(id: string): NotificationPayload {
  return {
    id,
    type: 'your_turn',
    title: `Alert ${id}`,
    body: `Body ${id}`,
    priority: 'normal',
    timestamp: Date.now(),
    actionUrl: '/test',
  };
}

function renderPanel(route = '/') {
  return render(<MessageCenterPanel />, { initialRoute: route });
}

beforeEach(async () => {
  navigateMock.mockReset();
  vi.mocked(acknowledgeAccountNotifications).mockReset();
  classOptionsHookMock.mockClear();
  judgeReads.getActiveJudgeAssignmentShows.mockReset();
  judgeReads.getActiveJudgeAssignmentShows.mockResolvedValue([]);
  classOptionsHookMock.mockReturnValue({ data: [] });
  authContext = {
    user: { id: 'user-1', email: 'test@test.com' },
    userWithRoles: { id: 'user-1', roles: ['exhibitor'], scopes: [], user_metadata: {} },
    isSecretary: false,
    isAdmin: false,
    hasRole: () => false,
  };
  useNotificationStore.setState({
    preferences: { ...DEFAULT_PREFERENCES },
    isInRing: false,
    recentAlerts: [],
    unreadCount: 0,
    isCenterOpen: true,
    permissionStatus: 'default' as NotificationPermission,
  });
  const { useAnnouncementStore } = await import('@/store/announcementStore');
  (useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
    announcements: [],
    unreadCount: 0,
    currentShowIds: [],
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  });
  const { useMessageStore } = await import('@/store/messageStore');
  (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
    threads: [],
    unreadCount: 0,
    isLoading: false,
    error: null,
    currentShowIds: [],
    subscribe: vi.fn(),
    markThreadRead: vi.fn(),
  });
  const { useShowStore } = await import('@/store/showStore');
  (useShowStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
    shows: [
      { id: 'show-1', name: 'Spring Trial', clubId: 'club-1' },
      { id: 'show-2', name: 'Summer Trial', clubId: 'club-1' },
    ],
  });
});

/** The compose form is its own chunk, so it arrives a tick after the panel opens. */
const composerReady = () =>
  waitFor(() => expect(screen.queryByTestId('compose-loading')).not.toBeInTheDocument());

describe('MessageCenterPanel', () => {
  it('renders a right-side Message Center dialog', () => {
    renderPanel();
    const dialog = screen.getByRole('dialog', { name: /message center/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog.querySelector('.slide-over-panel')).toHaveClass('right-0');
  });

  it('orders tabs as Notifications and Show messages', () => {
    renderPanel();
    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent);
    expect(tabs).toEqual(['Notifications', 'Show messages']);
    expect(screen.queryByRole('tab', { name: 'Announcements' })).not.toBeInTheDocument();
  });

  it('defaults to the Notifications tab', () => {
    useNotificationStore.getState().addAlert(makePayload('1'));
    renderPanel();
    expect(screen.getByText('Alert 1')).toBeInTheDocument();
  });

  it('words a conflict one dog away in the singular and more in the plural (MYK9-1941)', () => {
    useNotificationStore.getState().addAlert({
      ...makePayload('conflicts'),
      data: {
        conflicts: [
          { className: 'Buried Novice B', dogsAhead: 1 },
          { className: 'Exterior Open A', dogsAhead: 3 },
        ],
      },
    });
    renderPanel();

    expect(screen.getByText('Also 1 dog away in Buried Novice B')).toBeInTheDocument();
    expect(screen.getByText('Also 3 dogs away in Exterior Open A')).toBeInTheDocument();
  });

  it('acknowledges an account notice only when View is clicked', () => {
    useNotificationStore.getState().addAlert({
      ...makePayload('account-1'),
      data: { accountNotificationUserId: 'user-1' },
    });
    renderPanel();

    expect(acknowledgeAccountNotifications).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: /view/i }));

    expect(acknowledgeAccountNotifications).toHaveBeenCalledWith(
      [expect.objectContaining({ payload: expect.objectContaining({ id: 'account-1' }) })],
      'user-1'
    );
    expect(navigateMock).toHaveBeenCalledWith('/test');
  });

  // MYK9-1003: the secretary's notice that a waitlist spot went out
  // automatically, built by the real row mapper, reads in the bell and opens
  // the show's Waitlist tab.
  it('shows the automatic waitlist offer notice and opens the Waitlist tab', () => {
    useNotificationStore.getState().addAlert(
      buildAccountNotificationPayload(
        {
          id: 'notif-wl-1',
          type: 'waitlist_auto_offer',
          message:
            'Rex was offered the open spot in Novice A automatically. The spot is held for 48 hours for payment. You can turn automatic offers off in Waitlist settings.',
          deep_link_url: '/shows/show-1/entries?tab=waitlist',
          created_at: '2026-10-04T12:00:00.000Z',
        },
        'user-1'
      )
    );
    renderPanel();

    expect(screen.getByText('Waitlist offer sent')).toBeInTheDocument();
    expect(
      screen.getByText(/Rex was offered the open spot in Novice A automatically/)
    ).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: /view/i }));
    expect(navigateMock).toHaveBeenCalledWith('/shows/show-1/entries?tab=waitlist');
    expect(acknowledgeAccountNotifications).toHaveBeenCalledOnce();
  });

  it('preserves a modified View click for opening the club in another tab', () => {
    useNotificationStore.getState().addAlert({
      ...makePayload('account-1'),
      data: { accountNotificationUserId: 'user-1' },
    });
    renderPanel();

    fireEvent.click(screen.getByRole('link', { name: /view/i }), { metaKey: true });

    expect(navigateMock).not.toHaveBeenCalled();
    expect(acknowledgeAccountNotifications).toHaveBeenCalledOnce();
  });

  it('opens a show-day alert View link without reloading the page (MYK9-3530)', () => {
    useNotificationStore.getState().addAlert(makePayload('show-day'));
    renderPanel();

    const followed = fireEvent.click(screen.getByRole('link', { name: /view/i }));

    expect(followed).toBe(false);
    expect(navigateMock).toHaveBeenCalledWith('/test');
  });

  it('acknowledges an account notice when dismissed', () => {
    useNotificationStore.getState().addAlert({
      ...makePayload('account-1'),
      data: { accountNotificationUserId: 'user-1' },
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /dismiss notification account-1/i }));

    expect(acknowledgeAccountNotifications).toHaveBeenCalledWith(
      [expect.objectContaining({ payload: expect.objectContaining({ id: 'account-1' }) })],
      'user-1'
    );
  });

  it('acknowledges unread account notices when Mark all read is clicked', () => {
    useNotificationStore.getState().addAlert({
      ...makePayload('account-1'),
      data: { accountNotificationUserId: 'user-1' },
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /mark all read/i }));

    expect(acknowledgeAccountNotifications).toHaveBeenCalledWith(
      [expect.objectContaining({ payload: expect.objectContaining({ id: 'account-1' }) })],
      'user-1'
    );
  });

  it('shows a compose action for staff users', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1'],
    });

    renderPanel();

    expect(screen.getByRole('button', { name: /compose/i })).toBeInTheDocument();
  });

  it('requires staff users to pick a show before composing when multiple shows are active', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1', 'show-2'],
    });

    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    expect(screen.getByRole('dialog', { name: /compose show message/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });

  it('preselects the show from the current URL when opening compose', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1', 'show-2'],
    });

    renderPanel('/secretary/messages?showId=show-1');
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    expect(screen.getByTestId('message-show-composer')).toHaveTextContent('Composer for show-1');
    expect(screen.queryByText(/Select a show to continue/i)).not.toBeInTheDocument();
  });

  it('ignores an invalid URL show when opening compose', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1', 'show-2'],
    });

    renderPanel('/secretary/messages?showId=unknown');
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    expect(screen.getByText(/Select a show to continue/i)).toBeInTheDocument();
    expect(screen.queryByText(/Composer for unknown/i)).not.toBeInTheDocument();
  });

  it('does not load compose class options until staff opens compose', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1'],
    });

    renderPanel();

    expect(screen.queryByRole('dialog', { name: /compose show message/i })).not.toBeInTheDocument();
    expect(classOptionsHookMock).not.toHaveBeenCalled();
  });

  it('opens the secretary full communication view from Message Center', () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };

    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /open full view/i }));

    expect(navigateMock).toHaveBeenCalledWith('/secretary/messages');
  });

  it('lets staff compose from managed shows even without an active show subscription', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: [],
    });

    renderPanel();
    expect(screen.getByRole('button', { name: /compose/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    expect(screen.getByRole('dialog', { name: /compose show message/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByText('Spring Trial')).toBeInTheDocument();
    expect(screen.getByText('Summer Trial')).toBeInTheDocument();
  });

  it('shows a calm load error when compose class options fail', async () => {
    authContext = {
      user: { id: 'secretary-1', email: 'secretary@test.com' },
      userWithRoles: {
        id: 'secretary-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    classOptionsHookMock.mockReturnValue({
      data: undefined,
      isError: true,
      refetch: vi.fn(),
    });
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1'],
    });

    renderPanel('/shows/show-1');
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    expect(screen.getByText("Couldn't load classes for this show.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByTestId('message-show-composer')).not.toBeInTheDocument();
  });

  it('limits judge compose to show-wide messages only', async () => {
    authContext = {
      user: { id: 'judge-1', email: 'judge@test.com' },
      userWithRoles: {
        id: 'judge-1',
        roles: ['judge'],
        scopes: [],
        user_metadata: {},
        databaseUserId: 'person-judge-1',
      },
      isSecretary: false,
      isAdmin: false,
      hasRole: (role: string) => role === 'judge',
    };
    judgeReads.getActiveJudgeAssignmentShows.mockResolvedValue([
      { showId: 'show-1', firstTrialDate: '2026-10-10' },
    ]);

    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    const composer = await screen.findByTestId('message-show-composer');
    expect(composer).toHaveAttribute('data-allowed-recipients', 'all_show');
    expect(composer).toHaveAttribute('data-show-wide-lane', 'announcement');
    expect(screen.queryByRole('button', { name: /open full view/i })).not.toBeInTheDocument();
  });

  it('lets site admins compose through targeted message lanes', async () => {
    authContext = {
      user: { id: 'admin-1', email: 'admin@test.com' },
      userWithRoles: { id: 'admin-1', roles: ['site_admin'], scopes: [], user_metadata: {} },
      isSecretary: false,
      isAdmin: true,
      hasRole: (role: string) => role === 'site_admin',
    };
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      currentShowIds: ['show-1'],
    });

    renderPanel('/shows/show-1');
    fireEvent.click(screen.getByRole('button', { name: /compose/i }));
    await composerReady();

    const composer = screen.getByTestId('message-show-composer');
    expect(composer).toHaveAttribute('data-allowed-recipients', 'all_show,class,checked_in');
    expect(composer).toHaveAttribute('data-show-wide-lane', 'targeted');
  });

  it('renders messages and routes exhibitors to /messages/:showId', async () => {
    const { useMessageStore } = await import('@/store/messageStore');
    (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
      threads: [
        {
          id: 'thread-1',
          show_id: 'show-1',
          participant_id: 'user-1',
          participant_name: 'Trial Secretary',
          show_name: 'Spring Trial',
          last_message_at: '2026-06-04T12:00:00Z',
          created_at: '2026-06-04T12:00:00Z',
          unread_count: 2,
          last_message_preview: 'Can you confirm your armband?',
        },
      ],
      unreadCount: 2,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /Show messages/ }));
    expect(screen.getByText('Can you confirm your armband?')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: /message center/i })).toHaveTextContent('2 unread');
    fireEvent.click(screen.getByRole('button', { name: /Spring Trial/i }));

    expect(navigateMock).toHaveBeenCalledWith('/messages/show-1');
    expect(useNotificationStore.getState().isCenterOpen).toBe(false);
  });

  it('routes staff users to /secretary/messages?showId=:showId', async () => {
    authContext = {
      user: { id: 'user-1', email: 'test@test.com' },
      userWithRoles: {
        id: 'user-1',
        roles: ['secretary'],
        scopes: SECRETARY_SCOPES,
        user_metadata: {},
      },
      isSecretary: true,
      isAdmin: false,
      hasRole: (role: string) => role === 'secretary',
    };
    const { useMessageStore } = await import('@/store/messageStore');
    (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
      threads: [
        {
          id: 'thread-1',
          show_id: 'show-1',
          participant_id: 'user-1',
          show_name: 'Spring Trial',
          last_message_at: '2026-06-04T12:00:00Z',
          created_at: '2026-06-04T12:00:00Z',
        },
      ],
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Show messages' }));
    fireEvent.click(screen.getByRole('button', { name: /Spring Trial/i }));

    expect(navigateMock).toHaveBeenCalledWith('/secretary/messages?showId=show-1');
  });

  it('renders independent empty states for every tab', () => {
    renderPanel();

    expect(screen.getByText('No notifications yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Show messages' }));
    expect(screen.getByText('No show messages yet')).toBeInTheDocument();
  });

  it('shows existing show-wide posts inside Show messages, not a separate Announcements tab', async () => {
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      announcements: [
        {
          id: 'announcement-1',
          title: 'Ring paused',
          content: 'Please stay nearby.',
          is_read: false,
        },
      ],
      unreadCount: 1,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /Show messages/ }));

    expect(screen.getByTestId('announcement-item')).toHaveTextContent('Ring paused');
    expect(screen.queryByRole('tab', { name: 'Announcements' })).not.toBeInTheDocument();
  });

  it('searches and sorts show announcements', async () => {
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      announcements: [
        {
          id: 'n',
          title: 'Newest note',
          content: 'x',
          priority: 'normal',
          is_read: true,
          created_at: '2026-11-03T10:00:00Z',
        },
        {
          id: 'u',
          title: 'Urgent weather',
          content: 'Rain delay',
          priority: 'urgent',
          is_read: false,
          created_at: '2026-11-01T10:00:00Z',
        },
      ],
      unreadCount: 1,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /Show messages/ }));
    const titles = () => screen.getAllByTestId('announcement-item').map(el => el.textContent ?? '');

    expect(titles()[0]).toContain('Newest note');
    fireEvent.change(screen.getByLabelText('Sort show messages'), {
      target: { value: 'priority' },
    });
    expect(titles()[0]).toContain('Urgent weather');
    fireEvent.change(screen.getByLabelText('Search show messages'), { target: { value: 'rain' } });
    expect(titles()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search show messages'), { target: { value: 'zzz' } });
    expect(screen.getByText('No announcements match')).toBeInTheDocument();
  });

  it('shows a retry action when message loading fails', async () => {
    const subscribe = vi.fn();
    const { useMessageStore } = await import('@/store/messageStore');
    (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
      error: 'Failed to load messages',
      currentShowIds: ['show-1'],
      subscribe,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Show messages' }));
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(subscribe).toHaveBeenCalledWith(['show-1']);
  });

  it('keeps message retry visible when show-wide posts are present', async () => {
    const subscribe = vi.fn();
    const { useAnnouncementStore } = await import('@/store/announcementStore');
    (
      useAnnouncementStore as unknown as { setState: (s: Record<string, unknown>) => void }
    ).setState({
      announcements: [
        {
          id: 'announcement-1',
          title: 'Ring paused',
          content: 'Please stay nearby.',
          is_read: false,
        },
      ],
    });
    const { useMessageStore } = await import('@/store/messageStore');
    (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
      error: 'Failed to load messages',
      currentShowIds: ['show-1'],
      subscribe,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: /Show messages/ }));

    expect(screen.getByTestId('announcement-item')).toHaveTextContent('Ring paused');
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(subscribe).toHaveBeenCalledWith(['show-1']);
  });

  it('marks unread message threads read when using the global mark-all action', async () => {
    useNotificationStore.getState().addAlert(makePayload('1'));
    const markThreadRead = vi.fn();
    const { useMessageStore } = await import('@/store/messageStore');
    (useMessageStore as unknown as { setState: (s: Record<string, unknown>) => void }).setState({
      threads: [
        {
          id: 'thread-1',
          show_id: 'show-1',
          participant_id: 'user-1',
          show_name: 'Spring Trial',
          last_message_at: '2026-06-04T12:00:00Z',
          created_at: '2026-06-04T12:00:00Z',
          unread_count: 2,
        },
        {
          id: 'thread-2',
          show_id: 'show-2',
          participant_id: 'user-1',
          show_name: 'Summer Trial',
          last_message_at: '2026-06-04T12:00:00Z',
          created_at: '2026-06-04T12:00:00Z',
          unread_count: 0,
        },
      ],
      unreadCount: 2,
      markThreadRead,
    });

    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /mark all read/i }));

    expect(markThreadRead).toHaveBeenCalledWith('thread-1');
    expect(markThreadRead).not.toHaveBeenCalledWith('thread-2');
  });

  describe('compose is a mode of the one panel (MYK9-1088)', () => {
    async function openComposeAsSecretary(route?: string) {
      authContext = {
        user: { id: 'secretary-1', email: 'secretary@test.com' },
        userWithRoles: {
          id: 'secretary-1',
          roles: ['secretary'],
          scopes: SECRETARY_SCOPES,
          user_metadata: {},
        },
        isSecretary: true,
        isAdmin: false,
        hasRole: (role: string) => role === 'secretary',
      };
      renderPanel(route);
      fireEvent.click(screen.getByRole('button', { name: /compose/i }));
      await composerReady();
    }

    it('renders the compose form inside the single panel, not a second dialog', async () => {
      await openComposeAsSecretary();

      const dialogs = screen.getAllByRole('dialog');
      expect(dialogs).toHaveLength(1);
      expect(dialogs[0]).toHaveAccessibleName(/compose show message/i);
      expect(dialogs[0]).toContainElement(screen.getByRole('combobox'));
      expect(dialogs[0].querySelector('.slide-over-panel')).not.toBeNull();
    });

    it('keeps focus inside the panel after Compose and after Back', async () => {
      await openComposeAsSecretary();
      const panel = () => screen.getByRole('dialog').querySelector('.slide-over-panel');
      expect(panel()).toContainElement(document.activeElement as HTMLElement);
      expect(document.activeElement).not.toBe(document.body);

      fireEvent.click(screen.getByRole('button', { name: /back/i }));
      expect(panel()).toContainElement(document.activeElement as HTMLElement);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /compose/i }));
    });

    it('Escape inside the show picker closes the popup but stays in compose', async () => {
      await openComposeAsSecretary();
      fireEvent.click(screen.getByRole('combobox'));
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
      expect(screen.getByRole('dialog', { name: /compose show message/i })).toBeInTheDocument();
    });

    it('Back returns to the Message Center list', async () => {
      await openComposeAsSecretary();

      fireEvent.click(screen.getByRole('button', { name: /back/i }));

      expect(screen.getByRole('dialog', { name: /message center/i })).toBeInTheDocument();
      expect(screen.getByRole('tablist')).toBeInTheDocument();
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });

    it('returns to the list after a message is sent', async () => {
      await openComposeAsSecretary('/secretary/messages?showId=show-1');

      fireEvent.click(screen.getByRole('button', { name: /mock send/i }));

      expect(screen.getByRole('dialog', { name: /message center/i })).toBeInTheDocument();
      expect(screen.queryByTestId('message-show-composer')).not.toBeInTheDocument();
    });

    it('Escape steps back to the list before closing the panel', async () => {
      await openComposeAsSecretary();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByRole('dialog', { name: /message center/i })).toBeInTheDocument();
      expect(useNotificationStore.getState().isCenterOpen).toBe(true);

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(useNotificationStore.getState().isCenterOpen).toBe(false);
    });
  });
});
