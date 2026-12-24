/**
 * Single source of truth for "which wizard-completion receipt renders
 * for `getShowStyle(show) = X` from `shows.style`". Used by WorkflowStepContent and by
 * the cascade-routing test.
 *
 * The registry is keyed by ShowStyle (exhaustive), so any future style
 * value will fail typecheck unless it gains an entry.
 *
 * Some styles need props beyond the base HeritageEntryReceivedProps:
 *   - Banner: the show's accent color (else `shows.brand_color`), club logo and place
 *   - Monogram and Heritage: the show's accent color and club logo
 *
 * Rather than have those leak into the base prop shape, each registry
 * entry is a render function that receives the base props *plus* an
 * `extras` bundle carrying the style-specific values. Most entries
 * ignore the extras and just spread the base props.
 */

import { type ReactElement } from 'react';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import type { ShowStyle } from '@/features/registries';
import { HeritageEntryReceived } from '@/features/heritage/wizard/HeritageEntryReceived';
import { HeadlineEntryReceived } from '@/features/headline/wizard/HeadlineEntryReceived';
import { MonogramEntryReceived } from '@/features/monogram/wizard/MonogramEntryReceived';
import { BannerEntryReceived } from '@/features/banner/wizard/BannerEntryReceived';
import { bannerFlagInput } from '@/features/banner/hooks/useBannerBrandColor';
import { FieldGuideEntryReceived } from '@/features/fieldGuide/wizard/FieldGuideEntryReceived';
import { GazetteEntryReceived } from '@/features/gazette/wizard/GazetteEntryReceived';
import { MagazineEntryReceived } from '@/features/magazine/wizard/MagazineEntryReceived';
import { PosterEntryReceived } from '@/features/poster/wizard/PosterEntryReceived';

/** Style-specific values the dispatcher carries alongside the base props. */
export interface StyledReceiptExtras {
  /** `shows.brand_color`; Banner's fallback when there is no accent color. */
  brandColor: string | null;
  /** The show's accent color and club logo. Used by Banner, Monogram, Heritage, Gazette, Poster, Magazine and Field Guide. */
  accentColor?: string | null | undefined;
  logoUrl?: string | null | undefined;
  /** "City, ST" where the show is held. Used by Banner, Field Guide and Gazette. */
  place?: string | null | undefined;
}

type StyledReceiptRenderer = (
  base: HeritageEntryReceivedProps,
  extras: StyledReceiptExtras
) => ReactElement;

export const STYLED_RECEIPT_BY_STYLE: Record<ShowStyle, StyledReceiptRenderer> = {
  heritage: (base, extras) => (
    <HeritageEntryReceived {...base} accentColor={extras.accentColor} logoUrl={extras.logoUrl} />
  ),
  headline: base => <HeadlineEntryReceived {...base} />,
  monogram: (base, extras) => (
    <MonogramEntryReceived {...base} accentColor={extras.accentColor} logoUrl={extras.logoUrl} />
  ),
  banner: (base, extras) => (
    <BannerEntryReceived
      {...base}
      brandColor={bannerFlagInput(extras.accentColor, extras.brandColor)}
      logoUrl={extras.logoUrl}
      place={extras.place}
    />
  ),
  fieldGuide: (base, extras) => (
    <FieldGuideEntryReceived
      {...base}
      accentColor={extras.accentColor}
      logoUrl={extras.logoUrl}
      place={extras.place}
    />
  ),
  gazette: (base, extras) => (
    <GazetteEntryReceived
      {...base}
      accentColor={extras.accentColor}
      logoUrl={extras.logoUrl}
      place={extras.place}
    />
  ),
  magazine: (base, extras) => <MagazineEntryReceived {...base} logoUrl={extras.logoUrl} />,
  poster: (base, extras) => (
    <PosterEntryReceived {...base} accentColor={extras.accentColor} logoUrl={extras.logoUrl} />
  ),
};
