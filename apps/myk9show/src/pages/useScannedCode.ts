import { useEffect, useState } from 'react';

import { normalizeCredential } from './SmartSignInPage.helpers';
import { validatePasscode, type ValidatePasscodeResult } from './validatePasscode';

/**
 * Whether a scanned code may be joined yet: `open` once it has been checked, `wait` while the
 * check runs, `retry` when it could not be made (no signal, or a pause for too many tries), `shut`
 * when the server says the code is wrong.
 */
export type ScanGate = 'open' | 'wait' | 'retry' | 'shut';

export interface ScannedCode {
  gate: ScanGate;
  /** A judge code's judge and show, to name on the join screen. */
  judge: { name: string; showName: string } | null;
  /** Why the code cannot be joined. */
  problem: string;
  retry: () => void;
}

/** A lookup that has not answered by now offers Try again; a late answer still counts. */
export const SCAN_LOOKUP_WAIT_MS = 8_000;

const NO_ANSWER = "Couldn't connect. Check your signal and try again.";

/**
 * MYK9-3705: checks a code that arrived by QR before anyone can join with it, so nobody joins
 * without first seeing whose classes it opens. The check is a preview: it never stamps the code
 * onto a session the phone already holds. Pass null where there is nothing to check: the gate is
 * then open.
 */
export function useScannedCode(code: string | null): ScannedCode {
  const [attempt, setAttempt] = useState(0);
  const [reply, setReply] = useState<{ key: string; result: ValidatePasscodeResult } | null>(null);
  const [slow, setSlow] = useState<string | null>(null);
  const key = code ? `${attempt}:${code}` : null;
  const result = reply && reply.key === key ? reply.result : null;
  const answered = result !== null;

  useEffect(() => {
    if (!code || !key || answered) return;
    const timer = window.setTimeout(() => setSlow(key), SCAN_LOOKUP_WAIT_MS);
    // Only the current try's answer counts: one replaced by Try again must not overwrite it.
    let current = true;
    void validatePasscode(normalizeCredential(code), { preview: true }).then(next => {
      if (current) setReply({ key, result: next });
    });
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [code, key, answered]);

  const retry = () => setAttempt(count => count + 1);
  const view = (gate: ScanGate, problem = '', judge: ScannedCode['judge'] = null) => ({
    gate,
    problem,
    judge,
    retry,
  });

  if (!key) return view('open');
  if (!result) return slow === key ? view('retry', NO_ANSWER) : view('wait');
  if (!result.ok) return view(result.kind === 'invalid' ? 'shut' : 'retry', result.message);
  const name = result.role === 'judge' ? result.judgeName : undefined;
  return view('open', '', name ? { name, showName: result.showName } : null);
}
