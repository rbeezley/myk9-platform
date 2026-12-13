import { InlineChoiceCard, type InlineChoice } from '@/components/common/InlineChoiceCard';
import type { ShowRegistrationGroup } from '@/components/entries/management/showRegistrationProjection';
import { countLabel } from '@/utils/pluralize';
import {
  canDeclineOnCard,
  pendingEntryIds,
  reviewDetail,
  reviewHeading,
  type ReviewCardModel,
} from './reviewCardModel';

export type ReviewChoiceId = 'accept' | 'waitlist' | 'decline';

/**
 * The dashboard's answer to "N entries to review" (MYK9-2833): accept, waitlist or decline the
 * oldest form, or open it. Presentation only: the caller does the write, and its own Undo toast
 * and decision-email step are the review screen's.
 */
export function ReviewEntriesCard({
  showName,
  model,
  openHref,
  offline,
  busy,
  onChoose,
}: {
  /** Which show this form is in: a secretary with several shows, or one dog in two, must be able to tell. */
  showName: string;
  model: ReviewCardModel;
  /** The review screen on this form's queue: where "Open entry" goes. */
  openHref: string;
  offline: boolean;
  busy: boolean;
  onChoose: (id: ReviewChoiceId, group: ShowRegistrationGroup) => void;
}) {
  const group = model.next;
  if (!group) return null;
  const blocked = offline || busy;
  // The buttons say how many entries the tap decides: the form's pending entries (MYK9-2963).
  const entries = countLabel(pendingEntryIds(group).length, 'entry', 'entries');
  const choices: InlineChoice[] = [
    {
      id: 'accept',
      label: `Accept ${entries}`,
      disabled: blocked,
      onSelect: () => onChoose('accept', group),
    },
    {
      id: 'waitlist',
      label: `Waitlist ${entries}`,
      disabled: blocked,
      onSelect: () => onChoose('waitlist', group),
    },
    ...(canDeclineOnCard(group)
      ? [
          {
            id: 'decline',
            label: `Decline ${entries}`,
            disabled: blocked,
            onSelect: () => onChoose('decline', group),
          },
        ]
      : []),
    { id: 'open', label: 'Open entry', href: openHref },
  ];
  return (
    <InlineChoiceCard
      testId="review-entries-card"
      heading={reviewHeading(group)}
      detail={
        offline
          ? `${showName} · ${reviewDetail(group, model)}. You're offline: reviews need a connection.`
          : `${showName} · ${reviewDetail(group, model)}`
      }
      choices={choices}
    />
  );
}
