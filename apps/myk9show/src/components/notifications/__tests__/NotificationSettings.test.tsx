import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@/test/utils/testUtils';
import { NotificationSettings } from '../NotificationSettings';
import { useNotificationStore } from '@/store/notificationStore';
import { useSettingsStore } from '@/store/settingsStore';
import { DEFAULT_PREFERENCES } from '@myk9/notifications';

// Mock sound/voice modules
vi.mock('@myk9/notifications', async () => {
  const actual = await vi.importActual('@myk9/notifications');
  return {
    ...actual,
    testSound: vi.fn(),
    speakWithConfig: vi.fn(),
    isSpeechSupported: vi.fn(() => true),
  };
});

// Mock the haptic feedback hook
vi.mock('@myk9/scoring-ui', () => ({
  useHapticFeedback: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    isSupported: true,
  }),
}));

import { testSound, speakWithConfig } from '@myk9/notifications';
import type { ReconcileOutcome } from '@/hooks/usePushSubscription';

const mockSubscribe = vi.fn<
  () => Promise<{ ok: true } | { ok: false; reason: 'permission-denied' | 'subscribe-failed' }>
>(() => Promise.resolve({ ok: true }));
const mockUnsubscribe = vi.fn(() => Promise.resolve({ ok: true as const }));
const mockReconcile = vi.fn<() => Promise<ReconcileOutcome>>(() => Promise.resolve('settled'));

vi.mock('@/hooks/usePushSubscription', () => ({
  usePushSubscription: vi.fn(() => ({
    subscribe: mockSubscribe,
    unsubscribe: mockUnsubscribe,
    reconcile: mockReconcile,
    isSupported: true,
  })),
}));

// This component reads the signed-in account so it can mirror leadDogs /
// pushEnabled into notification_preferences for the server-side proximity
// push. These tests render bare (no AuthProvider), so the hook is mocked
// alongside the others rather than wrapping every case in providers.
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'test-user-id' } }),
}));

// The mirror itself is covered by notificationPreferenceSync.test.ts; stub it
// here so a settings-UI test never reaches for Supabase.
// Typed like mockSubscribe above so `mock.calls[0][0]` is a real argument
// rather than an index into an empty tuple (tsconfig.test.json catches that).
const mockSyncNotificationPreferences = vi.fn<
  (
    authUserId: string | null | undefined,
    preferences: { leadDogs: number; pushEnabled?: boolean }
  ) => Promise<boolean>
>(() => Promise.resolve(true));
vi.mock('@/features/notifications/notificationPreferenceSync', () => ({
  syncNotificationPreferences: (
    authUserId: string | null | undefined,
    preferences: { leadDogs: number; pushEnabled?: boolean }
  ) => mockSyncNotificationPreferences(authUserId, preferences),
}));

const mockLoadSmsNotificationPreference =
  vi.fn<(authUserId: string | undefined) => Promise<Record<string, unknown> | null>>();
const mockSetRingAlertsEnabled = vi.fn<
  (authUserId: string | undefined, enabled: boolean) => Promise<boolean>
>(() => Promise.resolve(true));
const mockSetSmsDeliveryEnabled = vi.fn<
  (authUserId: string | undefined, enabled: boolean) => Promise<boolean>
>(() => Promise.resolve(true));
const mockClearSmsConsent = vi.fn<
  (authUserId: string | undefined, preference: Record<string, unknown>) => Promise<boolean>
>(() => Promise.resolve(true));
const mockRequestSmsCode = vi.fn<
  (phone: string, source: string) => Promise<{ status: 'code_sent'; phone: string }>
>(() => Promise.resolve({ status: 'code_sent', phone: '+12105550142' }));
const mockConfirmSmsCode = vi.fn<
  (
    phone: string,
    source: string,
    code: string
  ) => Promise<{ status: 'enabled'; phone: string; optInAt: string; writeToken: string }>
>(() =>
  Promise.resolve({
    status: 'enabled',
    phone: '+12105550142',
    optInAt: '2026-08-21T20:00:00.000Z',
    writeToken: '00000000-0000-4000-8000-000000000191',
  })
);

vi.mock('@/features/notifications/smsPreferenceService', () => ({
  SMS_CONSENT_TEXT_VERSION: 'sms-consent-v1',
  SMS_CONSENT_TEXT:
    'Text me when my dog is close to the ring. By checking this box I agree to receive SMS ring alerts from myK9Show at the number above. Msg & data rates may apply. Msg frequency varies. Reply STOP to cancel, HELP for help.',
  isValidSmsConsent: (
    row: { sms_phone_e164?: string | null; sms_opt_in_at?: string | null } | null,
    phone: string
  ) => Boolean(row?.sms_opt_in_at && row.sms_phone_e164 === phone),
  normalizeSmsPhone: (phone: string) =>
    phone.replace(/\D/g, '').length === 10 ? `+1${phone.replace(/\D/g, '')}` : null,
  loadSmsNotificationPreference: (authUserId: string | undefined) =>
    mockLoadSmsNotificationPreference(authUserId),
  setRingAlertsEnabled: (authUserId: string | undefined, enabled: boolean) =>
    mockSetRingAlertsEnabled(authUserId, enabled),
  setSmsDeliveryEnabled: (authUserId: string | undefined, enabled: boolean) =>
    mockSetSmsDeliveryEnabled(authUserId, enabled),
  clearSmsConsent: (authUserId: string | undefined, preference: Record<string, unknown>) =>
    mockClearSmsConsent(authUserId, preference),
  requestSmsCode: (phone: string, source: string) => mockRequestSmsCode(phone, source),
  confirmSmsCode: (phone: string, source: string, code: string) =>
    mockConfirmSmsCode(phone, source, code),
}));

// The text-message delivery option ships behind a kill switch that is OFF while
// SMS sending is deferred (see features.smsRingAlerts / smsRingAlertsFlag.ts).
// Force it ON for the suites below so the existing SMS coverage keeps exercising
// the real behaviour the flag will restore; the gate itself is covered by
// "SMS delivery kill switch", which flips this both ways. Reset in beforeEach so
// a flipped case cannot leak into a shuffled neighbour.
const smsFlagState = vi.hoisted(() => ({ enabled: true }));
vi.mock('@/features/notifications/smsRingAlertsFlag', () => ({
  smsRingAlertsEnabled: () => smsFlagState.enabled,
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

// Mock speechSynthesis for voice picker
const mockVoices = [
  { name: 'Samantha (Premium)', lang: 'en-US' },
  { name: 'Google US English', lang: 'en-US' },
  { name: 'Alex', lang: 'en-US' },
] as SpeechSynthesisVoice[];

Object.defineProperty(window, 'speechSynthesis', {
  value: {
    getVoices: () => mockVoices,
    speak: vi.fn(),
    cancel: vi.fn(),
    speaking: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
  writable: true,
});

Object.defineProperty(window, 'SpeechSynthesisUtterance', {
  value: class {
    text: string;
    lang = 'en-US';
    rate = 1;
    pitch = 1;
    volume = 1;
    voice: SpeechSynthesisVoice | null = null;
    constructor(text: string) {
      this.text = text;
    }
  },
  writable: true,
});

import { usePushSubscription } from '@/hooks/usePushSubscription';
import { notifications } from '@/lib/notifications';

const mockedUsePushSubscription = vi.mocked(usePushSubscription);

beforeEach(() => {
  vi.clearAllMocks();
  smsFlagState.enabled = true;
  mockedUsePushSubscription.mockImplementation(() => ({
    subscribe: mockSubscribe,
    unsubscribe: mockUnsubscribe,
    reconcile: mockReconcile,
    isSupported: true,
  }));
  mockReconcile.mockResolvedValue('settled');
  mockSubscribe.mockResolvedValue({ ok: true });
  mockUnsubscribe.mockResolvedValue({ ok: true });
  mockLoadSmsNotificationPreference.mockResolvedValue(null);
  useNotificationStore.setState({
    preferences: { ...DEFAULT_PREFERENCES },
    isInRing: false,
    recentAlerts: [],
    unreadCount: 0,
    permissionStatus: 'default' as NotificationPermission,
  });
  useSettingsStore.getState().updateSettings({ hapticFeedback: true });
});

/** The push switch is disabled while the mount-time reconcile runs; wait it out before tapping. */
async function enabledPushSwitch() {
  const pushSwitch = await screen.findByRole('switch', { name: /push notifications/i });
  await waitFor(() => expect(pushSwitch).not.toHaveAttribute('aria-disabled', 'true'));
  return pushSwitch;
}

describe('NotificationSettings push reconcile on mount', () => {
  it('flips a stale persisted On to Off once reconcile finds no device subscription', async () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, pushEnabled: true },
    });
    mockReconcile.mockImplementation(() => {
      useNotificationStore.getState().updatePreferences({ pushEnabled: false });
      return Promise.resolve('settled');
    });
    render(<NotificationSettings />);
    const pushSwitch = await screen.findByRole('switch', { name: /push notifications/i });
    await waitFor(() => expect(pushSwitch).not.toBeChecked());
    expect(mockReconcile).toHaveBeenCalledTimes(1);
  });

  it('re-reconciles when the service worker becomes ready after mount (delayed readiness)', async () => {
    let markReady!: (registration: unknown) => void;
    const ready = new Promise(resolve => {
      markReady = resolve;
    });
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready }, configurable: true });
    try {
      useNotificationStore.setState({
        preferences: { ...DEFAULT_PREFERENCES, pushEnabled: true },
      });
      // First pass: lookup timed out. Second pass (after ready): no subscription.
      mockReconcile.mockResolvedValueOnce('unavailable').mockImplementationOnce(() => {
        useNotificationStore.getState().updatePreferences({ pushEnabled: false });
        return Promise.resolve('settled');
      });
      render(<NotificationSettings />);
      const pushSwitch = await screen.findByRole('switch', { name: /push notifications/i });
      await waitFor(() => expect(pushSwitch).not.toHaveAttribute('aria-disabled', 'true'));
      expect(mockReconcile).toHaveBeenCalledTimes(1);
      expect(pushSwitch).toBeChecked();

      markReady({ pushManager: { getSubscription: () => Promise.resolve(null) } });

      await waitFor(() => expect(pushSwitch).not.toBeChecked());
      expect(mockReconcile).toHaveBeenCalledTimes(2);
      expect(mockReconcile).toHaveBeenLastCalledWith({ workerReady: true });
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('keeps the push switch disabled while reconcile is in flight', async () => {
    let finish!: () => void;
    mockReconcile.mockImplementation(
      () =>
        new Promise<ReconcileOutcome>(resolve => {
          finish = () => resolve('settled');
        })
    );
    render(<NotificationSettings />);
    const pushSwitch = await screen.findByRole('switch', { name: /push notifications/i });
    expect(pushSwitch).toHaveAttribute('aria-disabled', 'true');
    finish();
    await waitFor(() => expect(pushSwitch).not.toHaveAttribute('aria-disabled', 'true'));
  });
});

describe('NotificationSettings', () => {
  // --- Master toggle ---
  it('renders one ring-alert master toggle that says it stops both delivery options', async () => {
    render(<NotificationSettings />);
    expect(await screen.findByRole('switch', { name: /^ring alerts$/i })).toBeInTheDocument();
    expect(
      screen.getByText(/turn this off to stop both push notifications and text messages/i)
    ).toBeInTheDocument();
  });

  it('turns ring delivery off without stopping the global result-posted monitor', async () => {
    render(<NotificationSettings />);
    fireEvent.click(await screen.findByRole('switch', { name: /^ring alerts$/i }));
    await waitFor(() =>
      expect(mockSetRingAlertsEnabled).toHaveBeenCalledWith('test-user-id', false)
    );
    expect(useNotificationStore.getState().preferences.enabled).toBe(true);
  });

  it('renders canonical consent unchecked and normalizes through the opt-in service', async () => {
    render(<NotificationSettings />);
    const consent = await screen.findByRole('checkbox', {
      name: /Text me when my dog is close to the ring/i,
    });
    expect(consent).not.toBeChecked();
    expect(screen.getByText(/Reply STOP to cancel, HELP for help\./i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/mobile number/i), {
      target: { value: '(210) 555-0142' },
    });
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole('button', { name: /text me a code/i }));
    // Consent cannot be withdrawn mid-request and then confirmed anyway.
    expect(consent).toHaveAttribute('aria-disabled', 'true');

    fireEvent.change(await screen.findByLabelText(/6-digit code/i), {
      target: { value: '123456' },
    });
    expect(mockRequestSmsCode).toHaveBeenCalledWith('(210) 555-0142', 'account-settings');
    fireEvent.click(screen.getByRole('button', { name: /turn on text alerts/i }));

    await waitFor(() =>
      expect(mockConfirmSmsCode).toHaveBeenCalledWith(
        '(210) 555-0142',
        'account-settings',
        '123456'
      )
    );
    await waitFor(() => expect(screen.queryByLabelText(/6-digit code/i)).not.toBeInTheDocument());
  });

  it('goes back to consent when the number is edited, even if typed back', async () => {
    render(<NotificationSettings />);
    const input = await screen.findByLabelText(/mobile number/i);
    fireEvent.change(input, { target: { value: '(210) 555-0142' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Text me when my dog is close/i }));
    fireEvent.click(screen.getByRole('button', { name: /text me a code/i }));
    await screen.findByLabelText(/6-digit code/i);

    fireEvent.change(input, { target: { value: '(210) 555-014' } });
    fireEvent.change(input, { target: { value: '(210) 555-0142' } });

    expect(screen.queryByLabelText(/6-digit code/i)).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Text me when my dog/i })).not.toBeChecked();
  });

  it('takes a code already texted without sending another', async () => {
    render(<NotificationSettings />);
    fireEvent.change(await screen.findByLabelText(/mobile number/i), {
      target: { value: '(210) 555-0142' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Text me when my dog is close/i }));
    fireEvent.click(screen.getByRole('button', { name: /i already have a code/i }));
    fireEvent.change(screen.getByLabelText(/6-digit code/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /turn on text alerts/i }));

    await waitFor(() =>
      expect(mockConfirmSmsCode).toHaveBeenCalledWith(
        '(210) 555-0142',
        'account-settings',
        '123456'
      )
    );
    expect(mockRequestSmsCode).not.toHaveBeenCalled();
  });

  it('rejects an unresolvable number before the opt-in request', async () => {
    render(<NotificationSettings />);
    fireEvent.change(await screen.findByLabelText(/mobile number/i), {
      target: { value: '555-0142' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Text me when my dog is close/i }));
    fireEvent.click(screen.getByRole('button', { name: /text me a code/i }));
    expect(await screen.findByText(/enter a valid mobile number/i)).toBeInTheDocument();
    expect(mockRequestSmsCode).not.toHaveBeenCalled();
  });

  it('suppresses consent for a valid same-number record and disables SMS without clearing it', async () => {
    mockLoadSmsNotificationPreference.mockResolvedValue({
      auth_user_id: 'test-user-id',
      upcoming_runs: true,
      sms_enabled: true,
      sms_phone_e164: '+12105550142',
      sms_opt_in_at: '2026-08-20T12:00:00Z',
      sms_consent_text_version: 'sms-consent-v1',
      sms_opt_in_source: 'account-settings',
      sms_opt_out_at: null,
    });
    render(<NotificationSettings />);
    const textSwitch = await screen.findByRole('switch', { name: /text message/i });
    expect(
      screen.queryByRole('checkbox', { name: /Text me when my dog/i })
    ).not.toBeInTheDocument();
    fireEvent.click(textSwitch);
    await waitFor(() =>
      expect(mockSetSmsDeliveryEnabled).toHaveBeenCalledWith('test-user-id', false)
    );
    expect(mockClearSmsConsent).not.toHaveBeenCalled();
  });

  it('clears prior consent when the number changes and requires a fresh unchecked box', async () => {
    mockLoadSmsNotificationPreference.mockResolvedValue({
      auth_user_id: 'test-user-id',
      upcoming_runs: true,
      sms_enabled: true,
      sms_phone_e164: '+12105550142',
      sms_opt_in_at: '2026-08-20T12:00:00Z',
      sms_consent_text_version: 'sms-consent-v1',
      sms_opt_in_source: 'account-settings',
      sms_opt_out_at: null,
    });
    render(<NotificationSettings />);
    const input = await screen.findByLabelText(/mobile number/i);
    fireEvent.change(input, { target: { value: '2105559999' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(mockClearSmsConsent).toHaveBeenCalledWith(
        'test-user-id',
        expect.objectContaining({ sms_phone_e164: '+12105550142' })
      )
    );
    expect(screen.getByRole('checkbox', { name: /Text me when my dog/i })).not.toBeChecked();
  });

  it('renders lead dogs slider', () => {
    render(<NotificationSettings />);
    expect(screen.getByLabelText(/dogs ahead/i)).toBeInTheDocument();
  });

  it('mirrors the push toggle to the server so proximity push honours it', async () => {
    // Regression guard: the server-side run-proximity trigger reads
    // notification_preferences, so a preference that only ever lands in
    // localStorage silently stops applying once the PWA is closed.
    render(<NotificationSettings />);
    fireEvent.click(await enabledPushSwitch());

    await waitFor(() => expect(mockSyncNotificationPreferences).toHaveBeenCalled());
    expect(mockSyncNotificationPreferences.mock.calls[0][0]).toBe('test-user-id');
  });

  // --- Channels ---
  it('renders channel toggles (sound, vibration)', () => {
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /^sound$/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /^vibration$/i })).toBeInTheDocument();
  });

  it('renders push as a channel with explanation', () => {
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /push notifications/i })).toBeInTheDocument();
    expect(screen.getByText(/lock screen/i)).toBeInTheDocument();
  });

  it('calls subscribe when push is toggled on', async () => {
    render(<NotificationSettings />);
    fireEvent.click(await enabledPushSwitch());
    await waitFor(() => expect(mockSubscribe).toHaveBeenCalledTimes(1));
  });

  it('shows warning when push permission denied', async () => {
    mockSubscribe.mockResolvedValueOnce({ ok: false, reason: 'permission-denied' });
    render(<NotificationSettings />);
    fireEvent.click(await enabledPushSwitch());
    await waitFor(() =>
      expect(notifications.warning).toHaveBeenCalledWith(
        'Push notifications blocked. Check browser settings.'
      )
    );
  });

  // MYK9-549: subscribeToPush used to await the unguarded
  // `navigator.serviceWorker.ready`, which never settles when the registration
  // fails, is policy-blocked, or the browser is in private mode — the toggle
  // spun forever with no toast. usePushSubscription.subscribe() catches that
  // rejection and returns { ok: false, reason: 'subscribe-failed' }; pin that
  // the toggle reports the failure and springs back to off rather than
  // spinning or silently staying "on".
  // This is the component half only — usePushSubscription is mocked here, so
  // "returned to off" and "never went on" look identical (the Switch is
  // store-controlled). The hook half, which actually calls the real
  // subscribeToPush and asserts it rejects into 'subscribe-failed', is covered
  // separately by usePushSubscription.test.ts's "should return reason when
  // subscribeToPush throws".
  it('shows an error toast and returns the toggle to off when subscribeToPush fails', async () => {
    mockSubscribe.mockResolvedValueOnce({ ok: false, reason: 'subscribe-failed' });
    render(<NotificationSettings />);

    const pushSwitch = await enabledPushSwitch();
    expect(pushSwitch).toHaveAttribute('data-state', 'unchecked');

    fireEvent.click(pushSwitch);

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'We could not turn on push notifications. Try again, or leave private browsing — alerts cannot be delivered in a private window.'
      )
    );
    // pushEnabled was never flipped on, so the switch renders unchecked again —
    // not stuck mid-toggle or falsely showing "on".
    expect(pushSwitch).toHaveAttribute('data-state', 'unchecked');
    expect(useNotificationStore.getState().preferences.pushEnabled).toBe(false);
  });

  // MYK9-549 round 2: the subscribe path can now take up to 15s
  // (SUBSCRIBE_READY_TIMEOUT_MS) before it settles, and while it is pending the
  // only feedback used to be the Switch dimming — identical to "not supported".
  // Pin that a "Turning on…" affordance appears while the promise is pending
  // and disappears once it resolves.
  it('shows a "Turning on…" affordance while the push subscribe call is pending', async () => {
    let resolveSubscribe: (value: { ok: true }) => void = () => {};
    mockSubscribe.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveSubscribe = resolve;
        })
    );
    render(<NotificationSettings />);

    const pushSwitch = await enabledPushSwitch();
    fireEvent.click(pushSwitch);

    expect(await screen.findByText('Turning on…')).toBeInTheDocument();
    expect(pushSwitch).toHaveAttribute('aria-disabled', 'true');

    resolveSubscribe({ ok: true });

    await waitFor(() => expect(screen.queryByText('Turning on…')).not.toBeInTheDocument());
  });

  // --- Voice Announcements ---
  it('renders voice announcements master toggle', () => {
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /voice announcements/i })).toBeInTheDocument();
  });

  it('renders the timer warning switch on by default, separate from push voice', () => {
    render(<NotificationSettings />);
    const timer = screen.getByRole('switch', { name: /speak the scoresheet timer warning/i });
    expect(timer).toBeChecked();
    expect(screen.getByRole('switch', { name: /voice announcements/i })).not.toBeChecked();
    // Voice picker and Test Voice are reachable without push voice.
    expect(screen.getByRole('button', { name: /test voice/i })).toBeInTheDocument();
  });

  it('turning the timer switch off leaves push voice untouched', () => {
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole('switch', { name: /speak the scoresheet timer warning/i }));
    const prefs = useNotificationStore.getState().preferences;
    expect(prefs.timerVoiceEnabled).toBe(false);
    expect(prefs.voiceEnabled).toBe(false);
  });

  it('shows category toggles when voice is enabled', () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, voiceEnabled: true },
    });
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /run order alerts/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /results posted/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /class starting/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /^announcements$/i })).toBeInTheDocument();
  });

  it('hides category toggles when voice is disabled', () => {
    render(<NotificationSettings />);
    expect(screen.queryByRole('switch', { name: /run order alerts/i })).not.toBeInTheDocument();
  });

  it('toggles a voice category', () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, voiceEnabled: true },
    });
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole('switch', { name: /run order alerts/i }));
    expect(useNotificationStore.getState().preferences.voiceCategories.runOrder).toBe(false);
  });

  it('renders voice picker with grouped options', () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, voiceEnabled: true },
    });
    render(<NotificationSettings />);
    expect(screen.getByLabelText(/voice$/i)).toBeInTheDocument();
  });

  it('renders speed slider when voice enabled', () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, voiceEnabled: true },
    });
    render(<NotificationSettings />);
    expect(screen.getByText('Speed')).toBeInTheDocument();
  });

  it('test voice button calls speakWithConfig', () => {
    useNotificationStore.setState({
      preferences: {
        ...DEFAULT_PREFERENCES,
        voiceEnabled: true,
        voiceName: 'Alex',
        voiceRate: 1.5,
      },
    });
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole('button', { name: /test voice/i }));
    expect(speakWithConfig).toHaveBeenCalledWith('30 seconds remaining', {
      voiceName: 'Alex',
      voiceRate: 1.5,
    });
  });

  // --- Haptic feedback ---
  it('renders haptic feedback toggle', () => {
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /haptic feedback/i })).toBeInTheDocument();
    expect(screen.getByText(/vibrate on touch/i)).toBeInTheDocument();
  });

  it('reads haptic feedback state from settings store', () => {
    useSettingsStore.getState().updateSettings({ hapticFeedback: false });
    render(<NotificationSettings />);
    expect(screen.getByRole('switch', { name: /haptic feedback/i })).toHaveAttribute(
      'data-state',
      'unchecked'
    );
  });

  it('writes haptic feedback state to settings store on toggle', () => {
    useSettingsStore.getState().updateSettings({ hapticFeedback: false });
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole('switch', { name: /haptic feedback/i }));
    expect(useSettingsStore.getState().settings.hapticFeedback).toBe(true);
  });

  // --- Test notification ---
  it('fires test notification on button click', () => {
    render(<NotificationSettings />);
    fireEvent.click(screen.getByText(/test notification/i));
    expect(testSound).toHaveBeenCalled();
  });
});

describe('RingAlertsSettings after an inbound STOP', () => {
  const optedOut = {
    auth_user_id: 'test-user-id',
    upcoming_runs: false,
    sms_enabled: false,
    sms_phone_e164: '+12105550142',
    sms_opt_in_at: '2026-02-01T12:00:00.000Z',
    sms_consent_text_version: 'sms-consent-v1',
    sms_opt_in_source: 'account-settings',
    sms_opt_out_at: '2026-02-14T18:30:00.000Z',
    sms_consent_write_token: '00000000-0000-4000-8000-000000000191',
    sms_stop_muted_push_at: '2026-02-14T18:30:00.000Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_SMS_SENDING_NUMBER', '+12105550142');
    mockLoadSmsNotificationPreference.mockResolvedValue(optedOut);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('states when the exhibitor replied STOP', async () => {
    render(<NotificationSettings />);

    expect(await screen.findByText(/you replied STOP to ring alerts on/i)).toBeInTheDocument();
    expect(screen.getByText('Feb 14, 2026')).toBeInTheDocument();
  });

  it('shows the sending number, not just an instruction to reply', async () => {
    // Six months on the message thread is deleted, so "reply START" without a
    // number is unusable advice.
    render(<NotificationSettings />);

    await screen.findByText(/you replied STOP/i);
    expect(screen.getByText('(210) 555-0142')).toBeInTheDocument();
    expect(screen.getByText('START')).toBeInTheDocument();
  });

  it('offers no SMS toggle, because flipping it on would change nothing', async () => {
    // STOP is enforced by Twilio at the carrier; clearing our column does not
    // touch their block list. A lit-up toggle with no texts arriving is worse
    // than an honest explanation.
    render(<NotificationSettings />);

    await screen.findByText(/you replied STOP/i);
    expect(screen.queryByLabelText('Text message')).not.toBeInTheDocument();
    expect(document.getElementById('sms-enabled')).toBeNull();
  });

  it('never presents the row as SMS on', async () => {
    mockLoadSmsNotificationPreference.mockResolvedValue({ ...optedOut, sms_enabled: true });
    render(<NotificationSettings />);

    await screen.findByText(/you replied STOP/i);
    expect(document.getElementById('sms-enabled')).toBeNull();
  });

  it('names the control STOP actually turned off, not the one it did not', async () => {
    // STOP writes upcoming_runs = false, which drives the master "Ring alerts"
    // switch — NOT the switch labelled "Push notifications", which is backed by
    // pushEnabled and was never touched. Pointing at the latter sends the
    // exhibitor to a control that still reads as on, and they conclude the app
    // is lying to them.
    render(<NotificationSettings />);

    expect(await screen.findByText(/Ring alerts/)).toBeInTheDocument();
    expect(
      screen.getByText(/switch at the top of this card, which stops push notifications too/i)
    ).toBeInTheDocument();
  });

  it('lets the exhibitor remove the stored number without texting START', async () => {
    // The opt-in form, whose phone-field blur is the only other route to
    // clearSmsConsent, is hidden in this state. Without this button there is no
    // in-app way to erase the number — "you may opt out but we will never
    // forget you" is the wrong shape for a consent feature.
    render(<NotificationSettings />);

    const remove = await screen.findByRole('button', { name: /remove my number/i });
    fireEvent.click(remove);
    await waitFor(() => expect(mockClearSmsConsent).toHaveBeenCalledOnce());
  });

  it('does not flash the opt-in form while the preference is still loading', () => {
    mockLoadSmsNotificationPreference.mockReturnValue(new Promise(() => {}));
    render(<NotificationSettings />);

    expect(screen.queryByLabelText('Mobile number')).not.toBeInTheDocument();
    expect(screen.queryByText(/you replied STOP/i)).not.toBeInTheDocument();
  });

  it('does not claim STOP muted push when the exhibitor had already muted it', async () => {
    mockLoadSmsNotificationPreference.mockResolvedValue({
      ...optedOut,
      sms_stop_muted_push_at: null,
    });
    render(<NotificationSettings />);

    await screen.findByText(/you replied STOP/i);
    expect(screen.queryByText(/switch at the top of this card/i)).not.toBeInTheDocument();
  });

  it('points at support rather than inventing a number when none is configured', async () => {
    vi.stubEnv('VITE_SMS_SENDING_NUMBER', '');
    render(<NotificationSettings />);

    await screen.findByText(/you replied STOP/i);
    expect(screen.getByText(/support@myk9show\.com/i)).toBeInTheDocument();
  });

  it('shows the opt-in form again once the opt-out is cleared', async () => {
    mockLoadSmsNotificationPreference.mockResolvedValue({
      ...optedOut,
      sms_opt_out_at: null,
      sms_stop_muted_push_at: null,
      sms_enabled: true,
      upcoming_runs: true,
    });
    render(<NotificationSettings />);

    await waitFor(() => expect(document.getElementById('sms-enabled')).not.toBeNull());
    expect(screen.queryByText(/you replied STOP/i)).not.toBeInTheDocument();
  });
});

describe('SMS delivery kill switch', () => {
  const optedIn = {
    auth_user_id: 'test-user-id',
    upcoming_runs: true,
    sms_enabled: true,
    sms_phone_e164: '+12105550142',
    sms_opt_in_at: '2026-02-01T12:00:00.000Z',
    sms_consent_text_version: 'sms-consent-v1',
    sms_opt_in_source: 'account-settings',
    sms_opt_out_at: null,
    sms_consent_write_token: '00000000-0000-4000-8000-000000000191',
    sms_stop_muted_push_at: null,
  };
  const optedOut = {
    ...optedIn,
    sms_enabled: false,
    upcoming_runs: false,
    sms_opt_out_at: '2026-02-14T18:30:00.000Z',
    sms_stop_muted_push_at: '2026-02-14T18:30:00.000Z',
  };

  it('renders the text-message option when the switch is on', async () => {
    // The ON direction matters as much as the OFF one: an absence-only test
    // would still pass if the row had been deleted outright rather than gated.
    smsFlagState.enabled = true;
    mockLoadSmsNotificationPreference.mockResolvedValue(null);
    render(<NotificationSettings />);

    expect(await screen.findByRole('switch', { name: 'Text message' })).toBeInTheDocument();
    expect(screen.getByText(/one text when your dog is close to the ring/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/mobile number/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /text me a code/i })).toBeInTheDocument();
  });

  it('hides the whole text-message option when the switch is off', async () => {
    // No text can be sent while the proximity function is undeployed, so there
    // must be nothing here to consent to — not a disabled control, nothing.
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockResolvedValue(null);
    render(<NotificationSettings />);

    // Settle the load first, so this is not merely "it has not rendered yet".
    expect(await screen.findByRole('switch', { name: /^ring alerts$/i })).toBeInTheDocument();
    expect(screen.queryByText(/text message/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/one text when your dog is close to the ring/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/mobile number/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /text me a code/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/msg & data rates may apply/i)).not.toBeInTheDocument();
  });

  it('keeps push notifications reachable when the switch is off', async () => {
    // The gate must remove one delivery option, not the card.
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockResolvedValue(null);
    render(<NotificationSettings />);

    expect(
      await screen.findByRole('switch', { name: /^push notifications$/i })
    ).toBeInTheDocument();
  });

  it('stops promising text messages in the master-toggle description when off', async () => {
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockResolvedValue(null);
    render(<NotificationSettings />);

    await screen.findByRole('switch', { name: /^ring alerts$/i });
    expect(
      screen.queryByText(/turn this off to stop both push notifications and text messages/i)
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/turn this off to stop push notifications about your upcoming runs/i)
    ).toBeInTheDocument();
  });

  it('leaks no SMS mention from the STOP branch when off', async () => {
    // The opted-out path renders a non-interactive "Text message" line plus a
    // START / Remove-my-number panel — the branch most likely to survive a naive
    // gate placed on the toggle alone.
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockResolvedValue(optedOut);
    render(<NotificationSettings />);

    await screen.findByRole('switch', { name: /^ring alerts$/i });
    expect(screen.queryByText(/you replied STOP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/text message/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove my number/i })).not.toBeInTheDocument();
  });

  it('still shows the STOP branch when on', async () => {
    smsFlagState.enabled = true;
    mockLoadSmsNotificationPreference.mockResolvedValue(optedOut);
    render(<NotificationSettings />);

    expect(await screen.findByText(/you replied STOP to ring alerts on/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove my number/i })).toBeInTheDocument();
  });

  it('hides an existing opt-in rather than showing a toggle that sends nothing', async () => {
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockResolvedValue(optedIn);
    render(<NotificationSettings />);

    await screen.findByRole('switch', { name: /^ring alerts$/i });
    expect(document.getElementById('sms-enabled')).toBeNull();
    expect(screen.queryByText(/text message/i)).not.toBeInTheDocument();
  });

  it('names no text alerts in the load-failure message when off', async () => {
    smsFlagState.enabled = false;
    mockLoadSmsNotificationPreference.mockRejectedValue(new Error('offline'));
    render(<NotificationSettings />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/could not load your ring alert settings/i);
    expect(alert).not.toHaveTextContent(/text/i);
  });
});
