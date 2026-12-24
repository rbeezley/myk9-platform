// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmsSendError } from '../_shared/sms/smsProvider';
import { handleSmsOptIn, type SmsConsentRow } from './handler';

const send = vi.fn();
const findByUserId = vi.fn();
const saveConsent = vi.fn();
const clearConsent = vi.fn();
const claimSend = vi.fn();
const saveCode = vi.fn();
const confirm = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  findByUserId.mockResolvedValue(null);
  saveConsent.mockResolvedValue(true);
  clearConsent.mockResolvedValue(true);
  claimSend.mockResolvedValue('ok');
  confirm.mockResolvedValue({
    status: 'ok',
    consentTextVersion: 'sms-consent-v1',
    source: 'account-settings',
  });
  send.mockResolvedValue({ messageId: 'SM123' });
});

function run(body: Record<string, unknown> = {}, isAnonymous = false) {
  return handleSmsOptIn(
    {
      phone: '(210) 555-0142',
      consentTextVersion: 'sms-consent-v1',
      source: 'account-settings',
      code: '123456',
      ...body,
    },
    {
      authUserId: 'verified-user',
      isAnonymous,
      createWriteToken: () => '00000000-0000-4000-8000-000000000191',
      now: () => new Date('2026-08-21T20:00:00.000Z'),
      provider: { send },
      preferences: { findByUserId, saveConsent, clearConsent },
      createCode: () => '654321',
      codes: { claimSend, save: saveCode, confirm },
    }
  );
}

describe('handleSmsOptIn', () => {
  it('refuses an anonymous session before reading, writing or sending anything', async () => {
    await expect(run({}, true)).rejects.toMatchObject({ status: 403 });
    expect(findByUserId).not.toHaveBeenCalled();
    expect(saveConsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('normalizes and writes every consent field atomically before sending confirmation', async () => {
    await expect(run({ authUserId: 'attacker-chosen-user' })).resolves.toEqual({
      status: 'enabled',
      phone: '+12105550142',
      optInAt: '2026-08-21T20:00:00.000Z',
      writeToken: '00000000-0000-4000-8000-000000000191',
    });

    expect(saveConsent).toHaveBeenCalledWith(
      {
        auth_user_id: 'verified-user',
        sms_enabled: true,
        sms_phone_e164: '+12105550142',
        sms_opt_in_at: '2026-08-21T20:00:00.000Z',
        sms_consent_text_version: 'sms-consent-v1',
        sms_opt_in_source: 'account-settings',
        sms_opt_out_at: null,
        sms_consent_write_token: '00000000-0000-4000-8000-000000000191',
      },
      false
    );
    expect(send).toHaveBeenCalledWith({
      to: '+12105550142',
      body: "myK9Show: You're signed up for ring alerts. Msg & data rates may apply. Msg frequency varies. Reply HELP for help, STOP to cancel.",
    });
    expect(saveConsent.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]);
  });

  it('records the capture source stored with the code, not the confirming request’s', async () => {
    confirm.mockResolvedValue({
      status: 'ok',
      consentTextVersion: 'sms-consent-v1',
      source: 'entry-checkout',
    });
    await run();
    expect(saveConsent).toHaveBeenCalledWith(
      expect.objectContaining({ sms_opt_in_source: 'entry-checkout' }),
      false
    );
  });

  it('updates the existing per-user row without relying on partial-index upsert inference', async () => {
    findByUserId.mockResolvedValue({
      sms_enabled: false,
      sms_phone_e164: null,
      sms_opt_in_at: null,
      sms_consent_text_version: null,
      sms_opt_in_source: null,
      sms_opt_out_at: null,
      sms_consent_write_token: null,
    } satisfies SmsConsentRow);

    await run();
    expect(saveConsent).toHaveBeenCalledWith(expect.any(Object), true);
  });

  it('rejects invalid input without reading or writing preferences or sending', async () => {
    await expect(run({ phone: '555-0142', code: undefined })).rejects.toMatchObject({
      status: 400,
    });
    expect(findByUserId).not.toHaveBeenCalled();
    expect(saveConsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(claimSend).not.toHaveBeenCalled();
  });

  it('does not send when a concurrent delete makes the atomic update affect zero rows', async () => {
    findByUserId.mockResolvedValue({
      sms_enabled: false,
      sms_phone_e164: null,
      sms_opt_in_at: null,
      sms_consent_text_version: null,
      sms_opt_in_source: null,
      sms_opt_out_at: null,
      sms_consent_write_token: null,
    } satisfies SmsConsentRow);
    saveConsent.mockResolvedValue(false);

    await expect(run()).rejects.toMatchObject({ status: 409 });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends a code and stores no consent until it is confirmed', async () => {
    await expect(run({ code: undefined })).resolves.toEqual({
      status: 'code_sent',
      phone: '+12105550142',
    });

    expect(saveCode).toHaveBeenCalledWith({
      auth_user_id: 'verified-user',
      phone_e164: '+12105550142',
      code_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      consent_text_version: 'sms-consent-v1',
      opt_in_source: 'account-settings',
      expires_at: '2026-08-21T20:10:00.000Z',
    });
    expect(send).toHaveBeenCalledWith({
      to: '+12105550142',
      body: expect.stringContaining('654321'),
    });
    expect(saveConsent).not.toHaveBeenCalled();
  });

  it('stores nothing and reports failure when the code is definitely not sent', async () => {
    send.mockRejectedValue(new SmsSendError('refused', 'not-sent'));
    await expect(run({ code: undefined })).rejects.toMatchObject({ status: 502 });
    expect(saveCode).not.toHaveBeenCalled();
  });

  it('lets the code be entered when delivery is uncertain', async () => {
    send.mockRejectedValue(new SmsSendError('timed out', 'unknown'));
    await expect(run({ code: undefined })).resolves.toMatchObject({ status: 'code_sent' });
    expect(saveCode).toHaveBeenCalledTimes(1);
  });

  it('confirms with the same hash it stored for that account and number', async () => {
    await run({ code: undefined });
    await run({ code: '654321' });
    expect(confirm).toHaveBeenCalledWith(
      'verified-user',
      '+12105550142',
      saveCode.mock.calls[0][0].code_hash
    );
  });

  it.each([
    ['too_soon', 429],
    ['account_daily_cap', 429],
    ['platform_daily_cap', 503],
  ])('sends nothing when the send claim answers %s', async (answer, status) => {
    claimSend.mockResolvedValue(answer);
    await expect(run({ code: undefined })).rejects.toMatchObject({ status });
    expect(saveCode).not.toHaveBeenCalled();
    expect(saveConsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses a number outside the countries served', async () => {
    await expect(run({ phone: '+447911123456', code: undefined })).rejects.toMatchObject({
      status: 400,
    });
    expect(claimSend).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong', 400],
    ['expired', 410],
  ])('stores no consent when the code is %s', async (answer, status) => {
    confirm.mockResolvedValue({ status: answer });
    await expect(run()).rejects.toMatchObject({ status });
    expect(saveConsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects a malformed code without checking it', async () => {
    await expect(run({ code: '12' })).rejects.toMatchObject({ status: 400 });
    expect(confirm).not.toHaveBeenCalled();
    expect(saveConsent).not.toHaveBeenCalled();
  });

  it('does not resend for already-active same-number consent', async () => {
    findByUserId.mockResolvedValue({
      sms_enabled: true,
      sms_phone_e164: '+12105550142',
      sms_opt_in_at: '2026-08-20T12:00:00.000Z',
      sms_consent_text_version: 'sms-consent-v1',
      sms_opt_in_source: 'account-settings',
      sms_opt_out_at: null,
      sms_consent_write_token: '00000000-0000-4000-8000-000000000190',
    } satisfies SmsConsentRow);

    await expect(run({ code: undefined })).resolves.toEqual({
      status: 'already_enabled',
      phone: '+12105550142',
      optInAt: '2026-08-20T12:00:00.000Z',
      writeToken: '00000000-0000-4000-8000-000000000190',
    });
    expect(saveConsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(claimSend).not.toHaveBeenCalled();
  });

  it('asks for a new code when saving fails after the code is used', async () => {
    saveConsent.mockRejectedValue(new Error('database unavailable'));
    await expect(run()).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining('new code'),
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('clears consent when provider delivery fails', async () => {
    send.mockRejectedValue(new Error('network unavailable'));

    await expect(run()).rejects.toMatchObject({ status: 502 });
    expect(clearConsent).toHaveBeenCalledWith(
      'verified-user',
      expect.objectContaining({
        sms_phone_e164: '+12105550142',
        sms_opt_in_at: '2026-08-21T20:00:00.000Z',
        sms_consent_write_token: '00000000-0000-4000-8000-000000000191',
      })
    );
  });

  it('cannot let an older failed send erase a newer consent write', async () => {
    let storedToken = '';
    saveConsent.mockImplementation(async values => {
      storedToken = values.sms_consent_write_token;
      return true;
    });
    send.mockImplementation(async () => {
      storedToken = '00000000-0000-4000-8000-000000000192';
      throw new Error('older request timed out');
    });
    clearConsent.mockImplementation(async (_authUserId, write) => {
      if (storedToken !== write.sms_consent_write_token) return false;
      storedToken = '';
      return true;
    });

    await expect(run()).rejects.toMatchObject({ status: 502 });
    expect(storedToken).toBe('00000000-0000-4000-8000-000000000192');
  });
});
