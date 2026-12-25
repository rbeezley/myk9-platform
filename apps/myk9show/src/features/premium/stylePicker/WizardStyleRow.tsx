import { useEffect } from 'react';
import type { ShowDraft } from '@/store/wizardStore';
import { resolvePremiumStyle, type PremiumStyle } from '@/types/premium-types';
import { isScentWork } from './catalog';
import { StyleRow } from './StyleRow';
import { useLastPublishedStyle } from './useLastPublishedStyle';

interface WizardStyleRowProps {
  show: ShowDraft;
  trialTypes: ReadonlyArray<string | null | undefined>;
  /** True when the wizard is adding to a saved show, whose style is left as it is. */
  isExistingShow: boolean;
  onUpdate: (patch: Partial<ShowDraft>) => void;
}

/** Create Show: a new show starts in the club's last published style until one is picked. */
export function WizardStyleRow({
  show,
  trialTypes,
  isExistingShow,
  onUpdate,
}: WizardStyleRowProps) {
  const last = useLastPublishedStyle(show.clubId, !isExistingShow && !show.stylePicked);
  const style = resolvePremiumStyle(show.style);
  const scentWork = isScentWork(trialTypes);

  useEffect(() => {
    if (last && last !== style) onUpdate({ style: last });
  }, [last, style, onUpdate]);

  return (
    <div className="border-t border-border py-4">
      <StyleRow
        title="Premium style"
        picker={{
          showName: show.name,
          value: style,
          published: null,
          scentWork,
          mode: 'form',
          onChoose: (chosen: PremiumStyle) => onUpdate({ style: chosen, stylePicked: true }),
        }}
      >
        <p className="text-sm text-foreground">
          Used for your show page, premium list, entry blank and emails.
        </p>
        {last === style && (
          <p className="text-sm text-foreground">Same as your last published show.</p>
        )}
        {/* Trials are picked on a later step, so the advice also shows before any exists. */}
        {(scentWork || trialTypes.length === 0) && style !== 'fieldGuide' && (
          <p className="text-sm font-semibold text-foreground">
            Field Guide is recommended for scent work.
          </p>
        )}
      </StyleRow>
    </div>
  );
}
