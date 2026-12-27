import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  toBlankShow,
  toBlankTrials,
} from '@/components/shows/RegistrationWorkflow/entryBlankOptions';
import type { Trial } from '@/components/trials/types/trial.types';
import { getTrialRegistry, type ShowStyle } from '@/features/registries';
import { STYLED_ENTRY_BLANK_BY_STYLE } from '@/features/_shared/styledEntryBlankRegistry';
import type { ShowOfficial } from '@/hooks/queries/useShowOfficials';
import { getPublicEntryBlankClasses } from '@/services/database/classes/publicReads';
import type { Show } from '@/types/show-types';
import type { ConfirmedJudgeAssignment } from '@/services/database/_shared/judgeNamesByClass';
import { trialJudgesLabel } from '@/utils/classJudgeDisplay';
import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';
import { usePublicShowJudges } from './publicJudges';
import type { PaperEntryMethods } from './publicSubmission';

interface Options {
  show: Show;
  style: ShowStyle;
  trials: readonly Trial[];
  secretary: ShowOfficial | undefined;
  methods: PaperEntryMethods;
  /** The show's one entry-window zone, which the closing time is printed in. */
  timeZone: string;
  /** False when no paper entry can be sent now: nothing is read and nothing is returned. */
  enabled: boolean;
}

const isCancelled = (status: string | null | undefined) =>
  normalizeClassStatus(status ?? '') === CLASS_STATUS.CANCELLED;

/**
 * MYK9-3644: one judge line per trial. A class counts as judged by an assignment on the class,
 * or by one on its whole trial, as the premium reads it.
 */
function publicBlankJudges(
  trialIds: ReadonlySet<string>,
  classes: ReadonlyArray<{ id: string; trial_id: string }>,
  assignments: readonly ConfirmedJudgeAssignment[]
): { trial_id: string; judgeName: string }[] {
  const judged = new Set(assignments.map(a => a.classId));
  return [...trialIds].map(trialId => {
    const own = classes.filter(c => c.trial_id === trialId);
    const names = assignments.flatMap(a => {
      // A class assignment counts only while its class is still offered.
      const here = a.classId ? own.some(c => c.id === a.classId) : a.trialId === trialId;
      const name = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
      return here && name ? [name] : [];
    });
    return {
      trial_id: trialId,
      judgeName: trialJudgesLabel(
        [...new Set(names)].join(', '),
        !assignments.some(a => !a.classId && a.trialId === trialId) &&
          own.some(c => !judged.has(c.id))
      ),
    };
  });
}

/**
 * The blank entry form downloads for the public show page, one per sanctioning body. Empty until
 * there is something to enter, so the page draws no section around nothing.
 */
export function usePublicEntryBlanks({
  show,
  style,
  trials,
  secretary,
  methods,
  timeZone,
  enabled,
}: Options): ReactNode[] {
  const trialIds = trials.map(trial => trial.id);
  // Read for the class fees, which the landing's own class list does not carry. A blank with a
  // missing class or the wrong price is worse than none, so nothing renders until it succeeds.
  const classes = useQuery({
    queryKey: ['public-entry-blank-classes', show.id, trialIds.join(',')],
    queryFn: () => getPublicEntryBlankClasses(trialIds),
    enabled: enabled && trialIds.length > 0,
    staleTime: 60_000,
  });
  const judges = usePublicShowJudges(show.id);
  if (!enabled) return [];

  // A trial with nothing left to enter stays off the form: the blank prints a trial with no
  // classes as open in every box.
  const liveTrialIds = new Set(trials.filter(t => !isCancelled(t.status)).map(t => t.id));
  const offered = (classes.data ?? []).filter(
    c => liveTrialIds.has(c.trial_id) && !isCancelled(c.status)
  );
  const openTrials = trials.filter(t => offered.some(c => c.trial_id === t.id));
  const registryOf = (trial: Trial) =>
    getTrialRegistry({ registry_id: trial.registryId ?? null }).id;
  const registries = [...new Set(openTrials.map(registryOf))];
  const secretaryName = `${secretary?.firstName ?? ''} ${secretary?.lastName ?? ''}`.trim();

  return registries.map(registryId => {
    const own = openTrials.filter(t => registryOf(t) === registryId);
    const ownIds = new Set(own.map(t => t.id));
    const suffix = registries.length > 1 ? ` ${registryId}` : '';
    const Blank = STYLED_ENTRY_BLANK_BY_STYLE[style];
    // With one blank the button's own name is fine; two need telling apart once saved.
    const slug = `${show.name} ${registryId}`
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');
    return (
      // Unstyled, so the landing's `.landing-download` rules reach the button itself.
      <div key={registryId}>
        {Blank({
          label: `Download${suffix} entry blank (PDF)`,
          ...(suffix && { filename: `${slug}-entry-blank.pdf` }),
          className:
            'landing-download min-h-11 border-2 border-current bg-transparent text-current hover:bg-transparent hover:text-current',
          show: toBlankShow({ ...show, entryWindowTimeZone: timeZone }),
          trials: toBlankTrials(own),
          classes: offered.filter(c => ownIds.has(c.trial_id)),
          judges: judges.data
            ? publicBlankJudges(
                ownIds,
                offered.filter(c => ownIds.has(c.trial_id)),
                judges.data
              )
            : [],
          club: { name: show.clubName?.trim() || show.name },
          secretary: {
            name: secretaryName || null,
            poBox: methods.mail ? (secretary?.mailingAddress ?? null) : null,
            email: methods.email ? (secretary?.email ?? null) : null,
            methods,
          },
        })}
      </div>
    );
  });
}
