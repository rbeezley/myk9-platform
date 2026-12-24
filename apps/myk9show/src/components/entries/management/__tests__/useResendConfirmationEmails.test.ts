import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import {
  BULK_RESEND_CONCURRENCY,
  useResendConfirmationEmails,
} from '../useResendConfirmationEmails';

const send = vi.hoisted(() => vi.fn());

vi.mock('@/components/shows/RegistrationWorkflow/sendRegistrationConfirmationEmail', () => ({
  RECENTLY_SENT_MESSAGE: 'recently',
  sendRegistrationConfirmationEmail: send,
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), loading: vi.fn(() => 'toast-1') },
}));

const ids = Array.from({ length: 50 }, (_, index) => `reg-${index}`);
const entries = ids.map(
  registrationId =>
    ({
      registrationId,
      ownerName: `Owner ${registrationId}`,
      confirmationNumber: `C-${registrationId}`,
    }) as EntryManagementEntry
);

describe('useResendConfirmationEmails', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends a 50-form bulk resend at the set concurrency with one summary', async () => {
    let inFlight = 0;
    let peak = 0;
    send.mockImplementation(async () => {
      peak = Math.max(peak, ++inFlight);
      await Promise.resolve();
      inFlight--;
      return { ok: true };
    });
    const { result } = renderHook(() => useResendConfirmationEmails(entries));

    await act(() => result.current.resendBulk(ids));

    expect(send).toHaveBeenCalledTimes(50);
    expect(peak).toBe(BULK_RESEND_CONCURRENCY);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Resent 50 confirmation emails', { id: 'toast-1' });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('names the forms that failed and leaves only them resendable', async () => {
    send.mockImplementation(async (id: string) => ({ ok: id !== 'reg-1' }));
    const { result } = renderHook(() => useResendConfirmationEmails(entries));

    await act(() => result.current.resendBulk(['reg-0', 'reg-1', 'reg-2']));

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Resent 2 of 3 confirmation emails. 1 failed.', {
      id: 'toast-1',
      description: 'Not sent: Owner reg-1 (C-reg-1)',
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(result.current.isResendDisabled('reg-0')).toBe(true);
    expect(result.current.isResendDisabled('reg-1')).toBe(false);
  });

  it('holds a form still waiting its turn so it cannot be sent twice', async () => {
    let finish: () => void = () => {};
    const gate = new Promise<void>(resolve => (finish = resolve));
    send.mockImplementation(async () => {
      await gate;
      return { ok: true };
    });
    const { result } = renderHook(() => useResendConfirmationEmails(entries));

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = result.current.resendBulk(ids);
    });

    expect(send).toHaveBeenCalledTimes(BULK_RESEND_CONCURRENCY);
    expect(result.current.isResendDisabled('reg-49')).toBe(true);
    await act(async () => {
      finish();
      await run;
    });
  });

  it('refuses a second batch while the first is sending, keeping its selection', async () => {
    let finish: () => void = () => {};
    const gate = new Promise<void>(resolve => (finish = resolve));
    send.mockImplementation(async () => {
      await gate;
      return { ok: true };
    });
    const { result } = renderHook(() => useResendConfirmationEmails(entries));
    const onStarted = vi.fn();

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = result.current.resendBulk(ids.slice(0, 3));
    });
    await act(() => result.current.resendBulk(ids.slice(3, 6), onStarted));

    expect(send).toHaveBeenCalledTimes(BULK_RESEND_CONCURRENCY);
    expect(onStarted).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await run;
    });
  });

  it('counts a form the server says was just sent as skipped, not resent', async () => {
    send.mockImplementation(async (id: string) =>
      id === 'reg-1' ? { ok: false, recentlySent: true } : { ok: true }
    );
    const { result } = renderHook(() => useResendConfirmationEmails(entries));

    await act(() => result.current.resendBulk(['reg-0', 'reg-1']));

    expect(toast.info).toHaveBeenCalledWith(
      'Resent 1 of 2 confirmation emails. 1 skipped, sent less than a minute ago.',
      { id: 'toast-1' }
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(result.current.isResendDisabled('reg-1')).toBe(true);
  });
});
