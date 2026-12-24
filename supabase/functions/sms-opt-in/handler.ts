import { HttpError } from '../_shared/http/responses.ts';
import { isServedSmsNumber } from '../_shared/sms/servedNumbers.ts';
import { buildSmsOptInCode, buildSmsOptInConfirmation, toE164 } from '../_shared/sms/smsMessage.ts';
import { smsDeliveryState, type SmsProvider } from '../_shared/sms/smsProvider.ts';

export const SMS_CONSENT_TEXT_VERSION = 'sms-consent-v1';
const SMS_CODE_TTL_MINUTES = 10;
export const SMS_OPT_IN_SOURCES = ['account-settings', 'entry-checkout'] as const;
export type SmsOptInSource = (typeof SMS_OPT_IN_SOURCES)[number];

export interface SmsOptInRequest {
  phone?: unknown;
  consentTextVersion?: unknown;
  source?: unknown;
  /** Absent: send a code. Present: confirm it and store the consent. */
  code?: unknown;
}

export interface SmsConsentRow {
  sms_enabled: boolean | null;
  sms_phone_e164: string | null;
  sms_opt_in_at: string | null;
  sms_consent_text_version: string | null;
  sms_opt_in_source: string | null;
  sms_opt_out_at: string | null;
  sms_consent_write_token: string | null;
}

export interface SmsConsentWrite extends SmsConsentRow {
  auth_user_id: string;
}

export interface SmsOptInPreferences {
  findByUserId(authUserId: string): Promise<SmsConsentRow | null>;
  saveConsent(values: SmsConsentWrite, rowExists: boolean): Promise<boolean>;
  clearConsent(authUserId: string, write: SmsConsentWrite): Promise<boolean>;
}

export const SMS_CODE_SEND_CLAIMS = [
  'ok',
  'too_soon',
  'account_daily_cap',
  'platform_daily_cap',
] as const;
export type SmsCodeSendClaim = (typeof SMS_CODE_SEND_CLAIMS)[number];

export interface PendingSmsCode {
  auth_user_id: string;
  phone_e164: string;
  code_hash: string;
  consent_text_version: string;
  opt_in_source: SmsOptInSource;
  expires_at: string;
}

export type SmsCodeConfirmation =
  { status: 'ok'; consentTextVersion: string; source: string } | { status: 'wrong' | 'expired' };

export interface SmsOptInCodes {
  claimSend(authUserId: string, phone: string): Promise<SmsCodeSendClaim>;
  /** Replaces any earlier pending code for the account. */
  save(pending: PendingSmsCode): Promise<void>;
  confirm(authUserId: string, phone: string, codeHash: string): Promise<SmsCodeConfirmation>;
}

export interface SmsOptInDependencies {
  authUserId: string;
  /** A passcode session is an anonymous sign-in: no account to hold consent. */
  isAnonymous: boolean;
  createWriteToken: () => string;
  createCode: () => string;
  now: () => Date;
  provider: SmsProvider;
  preferences: SmsOptInPreferences;
  codes: SmsOptInCodes;
}

const SEND_REFUSALS: Record<Exclude<SmsCodeSendClaim, 'ok'>, [number, string]> = {
  too_soon: [429, 'Too many codes requested. Please wait ten minutes and try again.'],
  account_daily_cap: [
    429,
    'You have reached the limit of codes for 24 hours. Please try again later.',
  ],
  platform_daily_cap: [503, 'Text alert sign-up is paused for now. Please try again later.'],
};

async function hashCode(authUserId: string, phone: string, code: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${authUserId}:${phone}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function isSmsOptInSource(value: unknown): value is SmsOptInSource {
  return typeof value === 'string' && SMS_OPT_IN_SOURCES.includes(value as SmsOptInSource);
}

export async function handleSmsOptIn(body: SmsOptInRequest, deps: SmsOptInDependencies) {
  if (deps.isAnonymous) throw new HttpError(403, 'Sign in with an account to turn on text alerts');

  const phone = typeof body.phone === 'string' ? toE164(body.phone) : null;
  if (!phone) throw new HttpError(400, 'Enter a valid mobile number');
  if (!isServedSmsNumber(phone)) {
    throw new HttpError(400, 'Text alerts work with US and Canadian mobile numbers only');
  }
  if (body.consentTextVersion !== SMS_CONSENT_TEXT_VERSION) {
    throw new HttpError(400, 'Consent wording is out of date');
  }
  if (!isSmsOptInSource(body.source)) {
    throw new HttpError(400, 'Unsupported consent source');
  }

  const current = await deps.preferences.findByUserId(deps.authUserId);
  if (
    current?.sms_enabled === true &&
    current.sms_phone_e164 === phone &&
    current.sms_opt_in_at !== null &&
    current.sms_consent_text_version === SMS_CONSENT_TEXT_VERSION &&
    current.sms_opt_in_source === body.source &&
    current.sms_opt_out_at === null &&
    current.sms_consent_write_token !== null
  ) {
    return {
      status: 'already_enabled' as const,
      phone,
      optInAt: current.sms_opt_in_at,
      writeToken: current.sms_consent_write_token,
    };
  }

  if (body.code === undefined) {
    return sendCode(deps, phone, body.source);
  }

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit code');
  const confirmation = await deps.codes.confirm(
    deps.authUserId,
    phone,
    await hashCode(deps.authUserId, phone, code)
  );
  if (confirmation.status === 'wrong') throw new HttpError(400, 'That code is not right');
  if (confirmation.status !== 'ok') {
    throw new HttpError(410, 'That code has expired. Ask for a new one.');
  }

  const write: SmsConsentWrite = {
    auth_user_id: deps.authUserId,
    sms_enabled: true,
    sms_phone_e164: phone,
    sms_opt_in_at: deps.now().toISOString(),
    sms_consent_text_version: confirmation.consentTextVersion,
    sms_opt_in_source: confirmation.source,
    sms_opt_out_at: null,
    sms_consent_write_token: deps.createWriteToken(),
  };

  // The code is used up by now, so every failure from here asks for a new one.
  let saved: boolean;
  try {
    saved = await deps.preferences.saveConsent(write, current !== null);
  } catch (error) {
    console.error('sms-opt-in: failed to save consent', {
      authUserId: deps.authUserId,
      error: error instanceof Error ? error.message : 'unknown',
    });
    throw new HttpError(500, 'We could not turn on text alerts. Ask for a new code.');
  }
  if (!saved) throw new HttpError(409, 'Text alert settings changed. Ask for a new code.');

  try {
    await deps.provider.send({ to: phone, body: buildSmsOptInConfirmation() });
  } catch (error) {
    try {
      await deps.preferences.clearConsent(deps.authUserId, write);
    } catch (clearError) {
      console.error('sms-opt-in: failed to clear consent after provider error', {
        authUserId: deps.authUserId,
        error: clearError instanceof Error ? clearError.message : 'unknown',
      });
    }
    console.error('sms-opt-in: confirmation delivery failed', {
      authUserId: deps.authUserId,
      error: error instanceof Error ? error.message : 'unknown',
    });
    throw new HttpError(502, 'We could not send the confirmation. Ask for a new code.');
  }

  return {
    status: 'enabled' as const,
    phone,
    optInAt: write.sms_opt_in_at,
    writeToken: write.sms_consent_write_token,
  };
}

async function sendCode(deps: SmsOptInDependencies, phone: string, source: SmsOptInSource) {
  const claim = await deps.codes.claimSend(deps.authUserId, phone);
  if (claim !== 'ok') throw new HttpError(...SEND_REFUSALS[claim]);

  const code = deps.createCode();
  const pending: PendingSmsCode = {
    auth_user_id: deps.authUserId,
    phone_e164: phone,
    code_hash: await hashCode(deps.authUserId, phone, code),
    consent_text_version: SMS_CONSENT_TEXT_VERSION,
    opt_in_source: source,
    expires_at: new Date(deps.now().getTime() + SMS_CODE_TTL_MINUTES * 60_000).toISOString(),
  };

  // Only a definite refusal is a failure: it leaves the earlier code working. A
  // timeout may still deliver, so it is treated as sent and the code can be entered.
  try {
    await deps.provider.send({ to: phone, body: buildSmsOptInCode(code) });
  } catch (error) {
    console.error('sms-opt-in: code delivery failed', {
      authUserId: deps.authUserId,
      error: error instanceof Error ? error.message : 'unknown',
    });
    if (smsDeliveryState(error) === 'not-sent') {
      throw new HttpError(502, 'We could not send the code. Please try again.');
    }
  }
  await deps.codes.save(pending);

  return { status: 'code_sent' as const, phone };
}
