/**
 * MYK9-3127: starting wording a club can drop into its premium template, then edit. It states what
 * the AKC Scent Work Regulations require or allow (Ch. 2 Sec. 19; Ch. 3 Secs. 32-36; Ch. 5 Sec. 13
 * and 36; Ch. 6 Secs. 7-8). Anything a club decides for itself (special awards, prizes, hours) is
 * left for the club to add. A template holds plain text, so a club's edits never change this.
 */
export const SUGGESTED_AKC_AWARDS =
  'Every team with a qualifying performance receives a dark green qualifying ribbon or rosette. Placements one through four receive ribbons or rosettes: First Place blue, Second Place red, Third Place yellow, Fourth Place white. Special awards the club offers, such as High in Trial, title or junior handler awards, are listed here. High in Trial is decided under the AKC Scent Work Regulations, Chapter 6.';

export const SUGGESTED_AKC_NOTICES =
  'Owners are responsible for any damage their dog inflicts to objects or premises. Dogs must wear a properly fitted collar or harness approved by the judge, and enter and leave the search area on a leash attached to it. No electronic collars, prong collars, head halters, choke chains or no-pull harnesses may be used during the search, and no odor-emitting collar may be worn or present in the search area. Spectators are welcome in the spectator area, and no dogs are permitted there. Anyone outside the search area must stay neutral and may not help a handler or point out a hide; the judge may ask a spectator who gives aid to leave the spectator area.';

/** MYK9-3129: the number a club must type before this wording is final; the editor warns while it is there. */
export const SUGGESTED_LIMITS_BLANK = '[number]';

/**
 * MYK9-3129: judging-hours and Detective-limit lines, added to the template's notes after what the club already
 * wrote. The 8 hours is the figure Topeka's premium states; the Detective limit is the club's own to fill in.
 */
export const SUGGESTED_ENTRY_LIMITS = `Judging is limited to 8 hours per judge per day. The Detective class is limited to ${SUGGESTED_LIMITS_BLANK} teams per day.`;

/** The notes with the suggested limit lines added after what is already there. */
export function withSuggestedEntryLimits(notes: string | null): string {
  const current = (notes ?? '').trim();
  return current ? `${current}\n\n${SUGGESTED_ENTRY_LIMITS}` : SUGGESTED_ENTRY_LIMITS;
}

/** True once the suggested limit lines are in the notes, so the button is not offered twice. */
export const hasSuggestedEntryLimits = (notes: string | null) =>
  (notes ?? '').includes('Judging is limited to 8 hours per judge per day.');

/** True while the Detective limit is still the placeholder, which would print as it is. */
export const hasUnfilledLimitBlank = (notes: string | null) =>
  (notes ?? '').includes(SUGGESTED_LIMITS_BLANK);
