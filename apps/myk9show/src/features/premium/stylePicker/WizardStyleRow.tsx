import { useEffect } from 'react';
import type { ShowDraft } from '@/store/wizardStore';
import {
  DEFAULT_PREMIUM_STYLE,
  resolvePremiumStyle,
  type PremiumStyle,
} from '@/types/premium-types';
import { isScentWork } from './catalog';
import { StyleRow } from './StyleRow';
import { isStyleChosen } from './isStyleChosen';
import { useLastPublishedStyle } from './useLastPublishedStyle';

interface WizardStyleRowProps {
  show: ShowDraft;
  trialTypes: ReadonlyArray<string | null | undefined>;
  onUpdate: (patch: Partial<ShowDraft>) => void;
}

/** Create Show: a new show starts in the club's last published style until one is picked. */
export function WizardStyleRow({ show, trialTypes, onUpdate }: WizardStyleRowProps) {
  const style = resolvePremiumStyle(show.style);
  const scentWork = isScentWork(trialTypes);
  // A style chosen before (here, or in an older draft) is never replaced.
  const followsClub = !isStyleChosen(show);
  const last = useLastPublishedStyle(show.clubId, followsClub);

  useEffect(() => {
    // `undefined` is "not read yet"; `null` is a club that has never published.
    if (last === undefined) return;
    const wanted = last ?? DEFAULT_PREMIUM_STYLE;
    if (wanted !== style) onUpdate({ style: wanted, styleInherited: true });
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
          onChoose: (chosen: PremiumStyle) => onUpdate({ style: chosen, styleInherited: false }),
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
