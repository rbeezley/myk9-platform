import { useQuery } from '@tanstack/react-query';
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
import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';
import { usePublicShowJudges } from './publicJudges';
import type { BlankSection, PaperEntryMethods } from './publicSubmission';

interface PublicEntryBlankProps {
  show: Show;
  style: ShowStyle;
  trials: readonly Trial[];
  secretary: ShowOfficial | undefined;
  methods: PaperEntryMethods;
  section?: BlankSection;
}

/** The blank entry form, one per sanctioning body, offered on the public show page. */
export function PublicEntryBlank({
  show,
  style,
  trials,
  secretary,
  methods,
  section,
}: PublicEntryBlankProps) {
  const trialIds = trials.map(trial => trial.id);
  // Read for the class fees, which the landing's own class list does not carry. A blank with a
  // missing class or the wrong price is worse than none, so nothing renders until it succeeds.
  const classes = useQuery({
    queryKey: ['public-entry-blank-classes', show.id, trialIds.join(',')],
    queryFn: () => getPublicEntryBlankClasses(trialIds),
    enabled: trialIds.length > 0,
    staleTime: 60_000,
  });
  const judges = usePublicShowJudges(show.id);
  const offered = (classes.data ?? []).filter(
    c => normalizeClassStatus(c.status ?? '') !== CLASS_STATUS.CANCELLED
  );
  // A trial with nothing left to enter stays off the form: the blank prints a trial with no
  // classes as open in every box.
  const openTrials = trials.filter(t => offered.some(c => c.trial_id === t.id));
  if (openTrials.length === 0) return null;

  const registries = [
    ...new Set(openTrials.map(t => getTrialRegistry({ registry_id: t.registryId ?? null }).id)),
  ];
  const secretaryName = `${secretary?.firstName ?? ''} ${secretary?.lastName ?? ''}`.trim();

  return (
    <section
      aria-label="Entry blank"
      className={section?.className}
      style={{ color: 'currentColor', ...section?.style }}
    >
      {registries.map(registryId => {
        const own = openTrials.filter(
          t => getTrialRegistry({ registry_id: t.registryId ?? null }).id === registryId
        );
        const ownIds = new Set(own.map(t => t.id));
        const suffix = registries.length > 1 ? ` ${registryId}` : '';
        const Blank = STYLED_ENTRY_BLANK_BY_STYLE[style];
        return (
          <div key={registryId}>
            {Blank({
              label: `Download${suffix} entry blank (PDF)`,
              className:
                'min-h-11 border-2 border-current bg-transparent text-current hover:bg-transparent hover:text-current',
              show: toBlankShow(show),
              trials: toBlankTrials(own),
              classes: offered.filter(c => ownIds.has(c.trial_id)),
              judges: (judges.data ?? []).flatMap(a => {
                const judgeName = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
                const trialId = a.trialId ?? offered.find(c => c.id === a.classId)?.trial_id;
                return trialId && judgeName ? [{ trial_id: trialId, judgeName }] : [];
              }),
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
      })}
    </section>
  );
}
