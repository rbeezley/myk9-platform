import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { handle } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { createTwilioSmsProvider, readTwilioConfig } from '../_shared/sms/twilioSmsProvider.ts';
import {
  handleSmsOptIn,
  SMS_CODE_SEND_CLAIMS,
  type SmsCodeConfirmation,
  type SmsCodeSendClaim,
  type SmsConsentRow,
  type SmsConsentWrite,
  type SmsOptInRequest,
} from './handler.ts';

const CONSENT_COLUMNS =
  'sms_enabled, sms_phone_e164, sms_opt_in_at, sms_consent_text_version, sms_opt_in_source, sms_opt_out_at, sms_consent_write_token';

handle<SmsOptInRequest>(
  { auth: 'jwt', origins: MYK9SHOW_ORIGINS },
  async ({ body, user, supabase }) => {
    if (!user) throw new HttpError(401, 'Authentication failed');

    let provider;
    try {
      provider = createTwilioSmsProvider(readTwilioConfig(name => Deno.env.get(name)));
    } catch {
      console.error('sms-opt-in: required provider configuration is missing');
      throw new HttpError(503, 'Text alerts are not available yet');
    }

    return handleSmsOptIn(body, {
      authUserId: user.id,
      isAnonymous: user.is_anonymous === true,
      createWriteToken: () => crypto.randomUUID(),
      now: () => new Date(),
      createCode: () => {
        // Rejection sampling keeps every 6-digit value equally likely.
        const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
        const value = new Uint32Array(1);
        do crypto.getRandomValues(value);
        while (value[0] >= limit);
        return String(value[0] % 1_000_000).padStart(6, '0');
      },
      provider,
      codes: {
        async claimSend(authUserId, phone) {
          const { data, error } = await supabase.rpc('claim_sms_code_send', {
            p_auth_user_id: authUserId,
            p_phone_e164: phone,
          });
          if (error || !SMS_CODE_SEND_CLAIMS.includes(data)) {
            throw new HttpError(503, 'Text alert confirmation is temporarily unavailable');
          }
          return data as SmsCodeSendClaim;
        },
        async save(pending) {
          const { error } = await supabase
            .from('sms_opt_in_codes')
            .upsert({ ...pending, attempts: 0 }, { onConflict: 'auth_user_id' });
          if (error) throw new HttpError(500, 'Could not start text alert confirmation');
        },
        async confirm(authUserId, phone, codeHash): Promise<SmsCodeConfirmation> {
          const { data, error } = await supabase.rpc('confirm_sms_opt_in_code', {
            p_auth_user_id: authUserId,
            p_phone_e164: phone,
            p_code_hash: codeHash,
          });
          const status = (data as { status?: unknown } | null)?.status;
          if (error || (status !== 'ok' && status !== 'wrong' && status !== 'expired')) {
            throw new HttpError(503, 'Text alert confirmation is temporarily unavailable');
          }
          if (status !== 'ok') return { status };
          const row = data as { consent_text_version: string; source: string };
          return { status, consentTextVersion: row.consent_text_version, source: row.source };
        },
      },
      preferences: {
        async findByUserId(authUserId) {
          const { data, error } = await supabase
            .from('notification_preferences')
            .select(CONSENT_COLUMNS)
            .eq('auth_user_id', authUserId)
            .maybeSingle();
          if (error) throw new HttpError(500, 'Could not load text alert settings');
          return (data as SmsConsentRow | null) ?? null;
        },
        async saveConsent(values: SmsConsentWrite, rowExists) {
          const query = supabase.from('notification_preferences');
          const { data, error } = rowExists
            ? await query
                .update(values)
                .eq('auth_user_id', values.auth_user_id)
                .select('auth_user_id')
                .maybeSingle()
            : await query.insert(values).select('auth_user_id').single();
          if (error) throw new HttpError(500, 'Could not save text alert consent');
          return data?.auth_user_id === values.auth_user_id;
        },
        async clearConsent(authUserId, write) {
          const { data, error } = await supabase
            .from('notification_preferences')
            .update({
              sms_enabled: false,
              sms_phone_e164: null,
              sms_opt_in_at: null,
              sms_consent_text_version: null,
              sms_opt_in_source: null,
              sms_opt_out_at: null,
              sms_consent_write_token: null,
            })
            .eq('auth_user_id', authUserId)
            .eq('sms_consent_write_token', write.sms_consent_write_token)
            .eq('sms_phone_e164', write.sms_phone_e164)
            .eq('sms_opt_in_at', write.sms_opt_in_at)
            .select('auth_user_id')
            .maybeSingle();
          if (error) throw new Error('Consent cleanup failed');
          return data?.auth_user_id === authUserId;
        },
      },
    });
  }
);
