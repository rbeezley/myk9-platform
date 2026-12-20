import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNotificationDelivery } from '../useNotificationDelivery';
import { useNotificationStore } from '@/store/notificationStore';
import { useToastStore } from '@/store/toastStore';
import { DEFAULT_PREFERENCES, playNotificationSound, speakWithConfig } from '@myk9/notifications';
import type { NotificationPayload } from '@myk9/notifications';

// Mock sound/voice modules to avoid Web Audio API in tests
vi.mock('@myk9/notifications', async () => {
  const actual = await vi.importActual<typeof import('@myk9/notifications')>('@myk9/notifications');
  return {
    ...actual,
    playNotificationSound: vi.fn(),
    speakWithConfig: vi.fn(),
    generateVoiceText: vi.fn(() => ({ text: 'Test voice', priority: 'normal' })),
  };
});

function makePayload(id: string): NotificationPayload {
  return {
    id,
    type: 'your_turn',
    title: 'Test',
    body: 'Test body',
    priority: 'normal',
    timestamp: Date.now(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useNotificationStore.setState({
    preferences: { ...DEFAULT_PREFERENCES, enabled: true },
    isInRing: false,
    recentAlerts: [],
    unreadCount: 0,
    isCenterOpen: false,
    permissionStatus: 'default' as NotificationPermission,
  });
  useToastStore.setState({ toasts: [] });
});

describe('useNotificationDelivery', () => {
  it('adds toast to toastStore when delivering', () => {
    const { result } = renderHook(() => useNotificationDelivery());
    const payload = makePayload('1');

    act(() => {
      result.current.deliver(payload);
    });

    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].payload.id).toBe('1');
  });

  it('adds alert to notificationStore when delivering', () => {
    const { result } = renderHook(() => useNotificationDelivery());

    act(() => {
      result.current.deliver(makePayload('1'));
    });

    expect(useNotificationStore.getState().recentAlerts).toHaveLength(1);
  });

  it('suppresses delivery when master toggle is off', () => {
    useNotificationStore.getState().updatePreferences({ enabled: false });
    const { result } = renderHook(() => useNotificationDelivery());

    act(() => {
      result.current.deliver(makePayload('1'));
    });

    expect(useToastStore.getState().toasts).toHaveLength(0);
    expect(useNotificationStore.getState().recentAlerts).toHaveLength(0);
  });

  it('calls speakWithConfig when voice is enabled and category matches', () => {
    useNotificationStore.setState({
      preferences: {
        ...DEFAULT_PREFERENCES,
        voiceEnabled: true,
        voiceCategories: {
          runOrder: true,
          results: true,
          classStarting: true,
          announcements: true,
        },
        voiceName: 'Samantha',
        voiceRate: 1.2,
      },
    });

    const { result } = renderHook(() => useNotificationDelivery());
    act(() => {
      result.current.deliver(makePayload('1'));
    });

    expect(vi.mocked(speakWithConfig)).toHaveBeenCalledWith('Test voice', {
      voiceName: 'Samantha',
      voiceRate: 1.2,
    });
  });

  it('does not speak when voice master toggle is off', () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_PREFERENCES, voiceEnabled: false },
    });

    const { result } = renderHook(() => useNotificationDelivery());
    act(() => {
      result.current.deliver(makePayload('1'));
    });

    expect(vi.mocked(speakWithConfig)).not.toHaveBeenCalled();
  });

  it('does not speak when category toggle is off', () => {
    useNotificationStore.setState({
      preferences: {
        ...DEFAULT_PREFERENCES,
        voiceEnabled: true,
        voiceCategories: {
          runOrder: false,
          results: true,
          classStarting: true,
          announcements: true,
        },
      },
    });

    const { result } = renderHook(() => useNotificationDelivery());
    act(() => {
      result.current.deliver(makePayload('1')); // type: 'your_turn' → category: runOrder
    });

    expect(vi.mocked(speakWithConfig)).not.toHaveBeenCalled();
  });

  describe('on a venue display (MYK9-3303)', () => {
    const vibrate = vi.fn();

    beforeEach(() => {
      window.history.pushState({}, '', '/tv/show-1');
      Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
      useNotificationStore.setState({
        preferences: {
          ...DEFAULT_PREFERENCES,
          enabled: true,
          soundEnabled: true,
          vibrationEnabled: true,
          voiceEnabled: true,
          voiceCategories: {
            runOrder: true,
            results: true,
            classStarting: true,
            announcements: true,
          },
        },
      });
    });

    afterEach(() => {
      window.history.pushState({}, '', '/');
      Reflect.deleteProperty(navigator, 'vibrate');
    });

    it('keeps the alert unread in the inbox but shows, sounds, speaks and vibrates nothing', () => {
      const { result } = renderHook(() => useNotificationDelivery());
      act(() => {
        result.current.deliver(makePayload('private-1'));
      });

      const { recentAlerts, unreadCount } = useNotificationStore.getState();
      expect(recentAlerts.map(a => a.payload.id)).toEqual(['private-1']);
      expect(unreadCount).toBe(1);
      expect(useToastStore.getState().toasts).toHaveLength(0);
      expect(vi.mocked(playNotificationSound)).not.toHaveBeenCalled();
      expect(vi.mocked(speakWithConfig)).not.toHaveBeenCalled();
      expect(vibrate).not.toHaveBeenCalled();
    });

    it('delivers normally again once the device leaves the board', () => {
      const { result } = renderHook(() => useNotificationDelivery());
      act(() => {
        window.history.pushState({}, '', '/my-shows');
        result.current.deliver(makePayload('after-board'));
      });

      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(vi.mocked(speakWithConfig)).toHaveBeenCalled();
      expect(vibrate).toHaveBeenCalled();
    });
  });
});
