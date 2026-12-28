import type { AccessCodeRpcRow } from '@/components/secretary/accessCodeRows';

import { isClassOnPaper } from '../classScoringModel';
import type { TrialPacketJudge } from './collateTrialPacket';

/**
 * MYK9-3705: the ONE rule for which judge's cover sheet carries which join code. A code on the
 * wrong cover hands someone another judge's scoring, so every doubt means no code.
 */
export interface CoverCodePlan {
  /** Join code by packet judge key. */
  codes: ReadonlyMap<string, string>;
  /** Judges who score on a phone and whose cover cannot carry their code. */
  missing: string[];
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * `judges` must be the WHOLE trial's packets, never a reprint's narrowed ones: two people who
 * share a name are one packet, and only the whole trial shows both.
 *
 * A judge gets a code only when: one of their classes is known to be scored on a phone (the
 * class's choice, else the show's; an unknown setting is not a yes); every one of their classes is
 * assigned to the same person; and that person's code row also carries the name on the cover.
 */
export function planCoverCodes(
  judges: readonly TrialPacketJudge[],
  rows: readonly AccessCodeRpcRow[],
  showUsesDeviceScoring: boolean | undefined
): CoverCodePlan {
  const codes = new Map<string, string>();
  const missing: string[] = [];
  for (const judge of judges) {
    const { judgeName } = judge;
    if (judgeName === null) continue;
    if (!scoresOnPhone(judge, showUsesDeviceScoring)) {
      if (judge.classes.some(item => item.scoresOnPaper === undefined)) missing.push(judgeName);
      continue;
    }
    const ids = new Set(judge.classes.map(item => item.judgePersonId));
    const [personId] = ids;
    const row =
      ids.size === 1 && personId
        ? rows.find(
            item =>
              item.role === 'judge' &&
              item.person_id === personId &&
              nameKey(item.judge_display_name ?? '') === nameKey(judgeName)
          )
        : undefined;
    if (row?.passcode) codes.set(judge.key, row.passcode);
    else missing.push(judgeName);
  }
  return { codes, missing };
}

export function scoresOnPhone(
  judge: TrialPacketJudge,
  showUsesDeviceScoring: boolean | undefined
): boolean {
  return judge.classes.some(
    item =>
      item.scoresOnPaper !== undefined &&
      isClassOnPaper(item.scoresOnPaper, showUsesDeviceScoring) === false
  );
}
