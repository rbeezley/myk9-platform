import { useEffect, useMemo, useState } from 'react';

import type { AccessCodeRpcRow } from '@/components/secretary/accessCodeRows';
import { useShowAccessCodes } from '@/components/secretary/useShowAccessCodes';

import type { TrialPacketJudge } from './collateTrialPacket';
import { planCoverCodes, scoresOnPhone } from './coverCodes';

/** Past this the packet prints without QR codes rather than keep a secretary waiting. */
export const JOIN_CODE_WAIT_MS = 4_000;

export interface CoverJoinCodes {
  /** Join code by packet judge key; null while the codes are still being read. */
  codes: ReadonlyMap<string, string> | null;
  missing: readonly string[];
}

const NO_ROWS: readonly AccessCodeRpcRow[] = [];

/**
 * MYK9-3705: reads the codes (get_show_access_codes, online only; the server decides who may)
 * and applies `planCoverCodes`. Offline, refused or slow give no codes, so printing is never
 * blocked. `codes` keeps its identity until a cover would change, so a built PDF is current
 * exactly while this value is.
 */
export function useCoverJoinCodes(
  showId: string,
  judges: readonly TrialPacketJudge[],
  showUsesDeviceScoring: boolean | undefined
): CoverJoinCodes {
  // Once asked for, asked until the panel closes: a report refresh empties the packet for a
  // moment, and that must not restart the lookup or its wait.
  const phoneNow = judges.some(judge => scoresOnPhone(judge, showUsesDeviceScoring));
  const [needed, setNeeded] = useState(phoneNow);
  if (phoneNow && !needed) setNeeded(true);
  const [online] = useState(() => navigator.onLine);
  const access = useShowAccessCodes(showId, online && needed);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!needed) return;
    const timer = window.setTimeout(() => setGaveUp(true), JOIN_CODE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [needed]);

  // Codes count only if they arrive before the packet gives up on them: a later answer must not
  // swap the packet she has already looked at.
  const [inTime, setInTime] = useState(false);
  if (access.state === 'loaded' && !gaveUp && !inTime) setInTime(true);
  if (access.state === 'error' && !gaveUp) setGaveUp(true);
  const loaded = inTime && access.state === 'loaded';
  const settled = !needed || loaded || !online || gaveUp;
  const plan = planCoverCodes(judges, loaded ? access.codes : NO_ROWS, showUsesDeviceScoring);
  const signature = settled ? JSON.stringify([...plan.codes]) : null;
  const codes = useMemo(
    () => (signature === null ? null : new Map(JSON.parse(signature) as [string, string][])),
    [signature]
  );

  return { codes, missing: settled ? plan.missing : [] };
}
