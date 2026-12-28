import { useEffect, useState } from 'react';

import { normalizeCredential } from './SmartSignInPage.helpers';
import { validatePasscode, type ValidatePasscodeResult } from './validatePasscode';

export interface ScannedCode {
  /** A judge code's judge and show, to name on the join screen. */
  judge: { name: string; showName: string } | null;
  /** Why the code will not work (it was replaced, or there is no signal). */
  problem: string;
}

const NOTHING: ScannedCode = { judge: null, problem: '' };

/**
 * MYK9-3705: looks up a code that arrived by QR, so the join screen can say whose classes it
 * opens before anyone taps Start. Only for a phone with no session at all: validating under an
 * anonymous session would stamp the new code onto it before they chose to join.
 */
export function useScannedCode(code: string | null, noSession: boolean): ScannedCode {
  const [result, setResult] = useState<ValidatePasscodeResult | null>(null);
  const [asked, setAsked] = useState(false);
  if (code && noSession && !asked) setAsked(true);

  // Keyed on the latch, not `noSession`: Start mints a session while the answer may still be due.
  useEffect(() => {
    if (!code || !asked) return;
    let active = true;
    void validatePasscode(normalizeCredential(code)).then(answer => {
      if (active) setResult(answer);
    });
    return () => {
      active = false;
    };
  }, [code, asked]);

  if (!result) return NOTHING;
  if (!result.ok) return { judge: null, problem: result.message };
  const name = result.role === 'judge' ? result.judgeName : undefined;
  return name ? { judge: { name, showName: result.showName }, problem: '' } : NOTHING;
}
