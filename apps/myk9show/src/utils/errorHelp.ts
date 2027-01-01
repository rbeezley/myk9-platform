import type { GuideSection } from '@/lib/help';
import { helpSectionUrl } from '@/lib/help';
import { extractErrorCode } from '@/utils/errorMessages';

/** The label on the link beside an error that has a guide answer. */
export const ERROR_HELP_LABEL = 'What does this mean?';

/**
 * MYK9-2882: the guide answer behind a plain-language error, keyed by the same
 * code `ERROR_CODE_MESSAGES` maps. Only an error with a real answer is listed, so
 * nothing else shows a link. `errorHelp.test.ts` fails when an anchor is missing
 * from its guide or a code is not a mapped error.
 */
export const ERROR_HELP: Readonly<Record<string, GuideSection>> = {
  // Dog deletion refused: the dog has paid or scored entries.
  MK002: { guide: 'exhibitor-guide', anchor: 'section-9--leave-a-class-withdraw-or-pull' },
  // Coin flips for ties are recorded in the secretary's results flow.
  MK016: { guide: 'secretary-guide', anchor: '23--post-results-to-exhibitors' },
  MK017: { guide: 'secretary-guide', anchor: '23--post-results-to-exhibitors' },
  MK021: { guide: 'secretary-guide', anchor: '23--post-results-to-exhibitors' },
  MK022: { guide: 'secretary-guide', anchor: '23--post-results-to-exhibitors' },
  MK018: { guide: 'secretary-guide', anchor: '23--post-results-to-exhibitors' },
  // Could not reach myK9Show: what offline means and what is saved.
  '08000': { guide: 'judge-steward-guide', anchor: 'when-the-internet-drops' },
  '08006': { guide: 'judge-steward-guide', anchor: 'when-the-internet-drops' },
};

/** The error's code, or its cause's: a translated error keeps the original as `cause`. */
function codeOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    const code = extractErrorCode(current);
    if (code) return code;
    current = (current as { cause?: unknown } | null)?.cause;
  }
  return undefined;
}

/** The help-site link for an error, or undefined when it has no answer (no dead links). */
export function errorHelpUrl(error: unknown): string | undefined {
  const code = codeOf(error);
  const section = code ? ERROR_HELP[code] : undefined;
  return section ? helpSectionUrl(section) : undefined;
}

/** A toast action opening a help-site link in a new tab; offline it just fails to load there. */
export function helpLinkAction(url: string): { label: string; onClick: () => void } {
  return {
    label: ERROR_HELP_LABEL,
    onClick: () => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
}

/** The toast action for an error, or undefined when it has no guide answer. */
export function errorHelpAction(
  error: unknown
): { label: string; onClick: () => void } | undefined {
  const url = errorHelpUrl(error);
  return url ? helpLinkAction(url) : undefined;
}

/**
 * "Target class is full": raised from a message, not a code, so it is listed apart.
 * The secretary guide's waitlist section covers what to do.
 */
export const MOVE_UP_FULL_HELP: GuideSection = {
  guide: 'secretary-guide',
  anchor: '7--manage-the-waitlist',
};
