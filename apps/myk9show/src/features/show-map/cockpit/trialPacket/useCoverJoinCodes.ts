import { useEffect, useMemo, useState } from 'react';

import { useShowAccessCodes } from '@/components/secretary/useShowAccessCodes';

import { isClassOnPaper } from '../classScoringModel';
import type { TrialPacketJudge } from './collateTrialPacket';

/** Judge join codes by the judge's person id. Never by name: two judges can share one. */
export type CoverJoinCodes = ReadonlyMap<string, string>;

/** Past this the packet prints without QR codes rather than keep a secretary waiting. */
export const JOIN_CODE_WAIT_MS = 4_000;

const NONE: CoverJoinCodes = new Map();

/** A named judge with a class scored on a phone, by the class's choice or else the show's. */
export function needsJoinCode(
  judge: TrialPacketJudge,
  showUsesDeviceScoring: boolean | undefined
): boolean {
  return (
    judge.judgeName !== null &&
    judge.classes.some(item => isClassOnPaper(item.scoresOnPaper, showUsesDeviceScoring) !== true)
  );
}

/**
 * The code for a judge's cover: none unless every class in the packet names the same person, so
 * a packet two same-named judges share, or one with an unknown assignment, gets no credential.
 */
export function joinCodeFor(
  codes: CoverJoinCodes,
  judge: TrialPacketJudge,
  showUsesDeviceScoring: boolean | undefined
): string | null {
  if (!needsJoinCode(judge, showUsesDeviceScoring)) return null;
  const ids = new Set(judge.classes.map(item => item.judgePersonId));
  const [id] = ids;
  return ids.size === 1 && id ? (codes.get(id) ?? null) : null;
}

/** Judges whose cover sheets should carry a QR code and cannot. */
export function judgesWithoutQr(
  codes: CoverJoinCodes | null,
  judges: readonly TrialPacketJudge[],
  showUsesDeviceScoring: boolean | undefined
): string[] {
  if (!codes) return [];
  return judges.flatMap(judge =>
    judge.judgeName &&
    needsJoinCode(judge, showUsesDeviceScoring) &&
    !joinCodeFor(codes, judge, showUsesDeviceScoring)
      ? [judge.judgeName]
      : []
  );
}

/**
 * MYK9-3705: the judges' join codes for the cover sheets, from get_show_access_codes (online
 * only; the server decides who may read them). Null while still reading. Offline, refused or
 * slow all give an empty set, so printing is never blocked. `needed` false (nothing in the
 * packet is scored on a phone) asks for none.
 */
export function useCoverJoinCodes(showId: string, needed: boolean): CoverJoinCodes | null {
  const [online] = useState(() => navigator.onLine);
  const access = useShowAccessCodes(showId, online && needed);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!needed) return;
    const timer = window.setTimeout(() => setGaveUp(true), JOIN_CODE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [needed]);

  const loaded = useMemo(
    () =>
      access.state === 'loaded'
        ? new Map(
            access.codes.flatMap(row =>
              row.role === 'judge' && row.person_id && row.passcode
                ? [[row.person_id, row.passcode] as const]
                : []
            )
          )
        : null,
    [access.state, access.codes]
  );

  if (!needed) return NONE;
  if (loaded) return loaded;
  return !online || access.state === 'error' || gaveUp ? NONE : null;
}
