import { useEffect, useMemo, useState } from 'react';

import { useShowAccessCodes } from '@/components/secretary/useShowAccessCodes';

/** Judge join codes by the judge's name; a name two judges share has none. */
export type CoverJoinCodes = ReadonlyMap<string, string>;

/** Past this the packet prints without QR codes rather than keep a secretary waiting. */
export const JOIN_CODE_WAIT_MS = 4_000;

const NONE: CoverJoinCodes = new Map();

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function joinCodeFor(codes: CoverJoinCodes, judgeName: string | null): string | null {
  return judgeName ? (codes.get(nameKey(judgeName)) ?? null) : null;
}

/** Named judges whose cover sheets will print with no QR code. */
export function judgesWithoutQr(
  codes: CoverJoinCodes | null,
  judges: readonly { judgeName: string | null }[]
): string[] {
  if (!codes) return [];
  return judges.flatMap(judge =>
    judge.judgeName && !joinCodeFor(codes, judge.judgeName) ? [judge.judgeName] : []
  );
}

/**
 * MYK9-3705: the judges' join codes for the cover sheets, from get_show_access_codes (online
 * only; the server decides who may read them). Null while still reading. Offline, refused or
 * slow all give an empty set, so printing is never blocked. `scoresOnDevices` false ("Judges
 * score on devices" is off) asks for none.
 */
export function useCoverJoinCodes(
  showId: string,
  scoresOnDevices: boolean
): CoverJoinCodes | null {
  const [online] = useState(() => navigator.onLine);
  const access = useShowAccessCodes(showId, online && scoresOnDevices);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setGaveUp(true), JOIN_CODE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const loaded = useMemo(() => {
    if (access.state !== 'loaded') return null;
    const byName = new Map<string, string | null>();
    for (const row of access.codes) {
      if (row.role !== 'judge' || !row.passcode || !row.judge_display_name) continue;
      const key = nameKey(row.judge_display_name);
      byName.set(key, byName.has(key) ? null : row.passcode);
    }
    return new Map([...byName].flatMap(([key, code]) => (code ? [[key, code] as const] : [])));
  }, [access.state, access.codes]);

  if (!scoresOnDevices) return NONE;
  if (loaded) return loaded;
  return !online || access.state === 'error' || gaveUp ? NONE : null;
}
