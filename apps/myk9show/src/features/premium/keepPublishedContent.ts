import type { ShowExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import type { GeneratedPremium, PremiumStyle } from '@/types/premium-types';
import { applyEditorCopyToPremium } from './premiumEditorCopy';

/**
 * The premium built from today's facts, in `style`, keeping what was published for this show
 * (cover, awards, notes), as the Edit show editor does. Without it, a change of style would put
 * the club template back. A snapshot built for another organization carries nothing over.
 */
export function keepPublishedContent(
  facts: GeneratedPremium,
  published: ShowExperienceSnapshot | null,
  style: PremiumStyle | string
): GeneratedPremium {
  if (!published || published.org !== facts.org) return { ...facts, style: style as PremiumStyle };
  return applyEditorCopyToPremium(facts, {
    style,
    supplemental: published.supplemental,
    narratives: facts.narratives,
  });
}
