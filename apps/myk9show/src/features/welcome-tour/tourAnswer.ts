/**
 * Whether this person has already answered the tour invitation (MYK9-3590). It is asked once: kept
 * on this device, so a show ground with no signal never asks again, and in the account preferences
 * so another device does not ask either.
 */
import { useCallback, useEffect, useState } from 'react';
import { userPreferencesService } from '@/services/preferences/userPreferencesService';
import { enqueuePreferenceWrite } from '@/services/preferences/themeSync';
import { logger } from '@/services/LoggingService';

/** Set on a browser that must never be offered the tour (the end-to-end suites). */
export const TOUR_OFF_KEY = 'myk9:welcome-tour:off';
export const answerKey = (userId: string) => `myk9:welcome-tour:${userId}`;

interface DeviceAnswer {
  answeredAt: number;
  /** False until the account has it. */
  synced: boolean;
}

export type TourAnswer = 'unknown' | 'answered' | 'unanswered';

function readDevice(userId: string): DeviceAnswer | null {
  try {
    const raw = localStorage.getItem(answerKey(userId));
    return raw ? (JSON.parse(raw) as DeviceAnswer) : null;
  } catch {
    return null;
  }
}

function writeDevice(userId: string, answer: DeviceAnswer): void {
  try {
    localStorage.setItem(answerKey(userId), JSON.stringify(answer));
  } catch {
    // Storage blocked: the account still records it.
  }
}

function isOff(): boolean {
  try {
    return localStorage.getItem(TOUR_OFF_KEY) !== null;
  } catch {
    return false;
  }
}

async function sendToAccount(userId: string, answeredAt: number): Promise<void> {
  try {
    await enqueuePreferenceWrite(userId, () =>
      userPreferencesService.updatePreferences(userId, {
        data: { secretaryTour: { answeredAt } },
      })
    );
    writeDevice(userId, { answeredAt, synced: true });
  } catch (error) {
    // Offline: the device copy stands and is sent on a later visit.
    logger.debug('Welcome tour answer not saved to the account yet', 'preferences', {
      error: String(error),
    });
  }
}

/** `ask` is false while there is no reason to look (not a secretary, or a show day). */
export function useTourAnswer(
  userId: string | undefined,
  ask: boolean
): { answer: TourAnswer; markAnswered: () => void } {
  const [known, setKnown] = useState<{ userId: string; answer: TourAnswer } | null>(null);
  // This device's own word needs no waiting, so it is read while rendering.
  const settledHere = Boolean(userId && ask && (isOff() || readDevice(userId)));

  useEffect(() => {
    if (!userId || !ask || isOff()) return;
    const device = readDevice(userId);
    if (device) {
      if (!device.synced) void sendToAccount(userId, device.answeredAt);
      return;
    }
    let current = true;
    userPreferencesService
      .loadPreferences(userId)
      .then(preferences => {
        const saved = preferences.data.secretaryTour;
        if (saved) writeDevice(userId, { answeredAt: saved.answeredAt, synced: true });
        if (current) setKnown({ userId, answer: saved ? 'answered' : 'unanswered' });
      })
      // Cannot tell, so do not ask: a second invitation is worse than none.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [userId, ask]);

  const markAnswered = useCallback(() => {
    if (!userId || readDevice(userId)) return;
    const answeredAt = Date.now();
    writeDevice(userId, { answeredAt, synced: false });
    setKnown({ userId, answer: 'answered' });
    void sendToAccount(userId, answeredAt);
  }, [userId]);

  const fromAccount = known && known.userId === userId ? known.answer : 'unknown';
  return { answer: settledHere ? 'answered' : fromAccount, markAnswered };
}
