import { useState } from 'react';
import { SMS_CONSENT_TEXT } from '@/features/notifications/smsPreferenceService';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface SmsOptInFieldsProps {
  phone: string;
  consentChecked: boolean;
  disabled: boolean;
  /** False once the number has consent, or while settings cannot be shown. */
  showConsent: boolean;
  onPhoneChange: (phone: string) => void;
  onPhoneBlur: () => void;
  onConsentChange: (checked: boolean) => void;
  /** Resolves true when a code is on its way to the number. */
  onRequestCode: () => Promise<boolean>;
  onConfirmCode: (code: string) => void;
}

/** Mobile number, consent, then the code texted to that number (MYK9-3444). */
export function SmsOptInFields({
  phone,
  consentChecked,
  disabled,
  showConsent,
  onPhoneChange,
  onPhoneBlur,
  onConsentChange,
  onRequestCode,
  onConfirmCode,
}: SmsOptInFieldsProps) {
  const [codeSentFor, setCodeSentFor] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const awaitingCode = codeSentFor === phone;

  async function requestCode() {
    setCode('');
    if (await onRequestCode()) setCodeSentFor(phone);
  }

  return (
    <div className="pl-6 space-y-3">
      <div className="space-y-1">
        <Label htmlFor="sms-phone">Mobile number</Label>
        <Input
          id="sms-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="(210) 555-0142"
          value={phone}
          disabled={disabled}
          onChange={event => {
            // An edited number starts again from consent, even if typed back.
            setCodeSentFor(null);
            setCode('');
            onPhoneChange(event.target.value);
          }}
          onBlur={onPhoneBlur}
        />
      </div>

      {showConsent && !awaitingCode && (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <label
            htmlFor="sms-consent"
            className="flex min-h-11 cursor-pointer items-start gap-3 text-sm"
          >
            <Checkbox
              id="sms-consent"
              checked={consentChecked}
              disabled={disabled}
              onCheckedChange={onConsentChange}
              className="mt-0.5"
            />
            <span>{SMS_CONSENT_TEXT}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              disabled={disabled}
              onClick={requestCode}
            >
              Text me a code
            </Button>
            {/* A reload loses this step; a code already texted is still good. */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              disabled={disabled || !consentChecked || !phone}
              onClick={() => setCodeSentFor(phone)}
            >
              I already have a code
            </Button>
          </div>
        </div>
      )}

      {showConsent && awaitingCode && (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <div className="space-y-1">
            <Label htmlFor="sms-code">6-digit code</Label>
            <p className="text-xs text-muted-foreground" role="status">
              Enter the code we texted to this number. It works for 10 minutes.
            </p>
            <Input
              id="sms-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              disabled={disabled}
              onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              disabled={disabled || code.length !== 6}
              onClick={() => onConfirmCode(code)}
            >
              Turn on text alerts
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              disabled={disabled}
              onClick={requestCode}
            >
              Send a new code
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
