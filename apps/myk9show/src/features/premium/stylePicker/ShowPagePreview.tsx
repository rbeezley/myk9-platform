import { ShowPublicLanding } from '@/components/shows/ShowDetails/ShowPublicLanding';
import type { PremiumStyle } from '@/types/premium-types';
import { PREMIUM_STYLE_LABELS } from '@/types/premium-types';
import { ScaledPage } from './ScaledPage';
import { useLandingPreviewData } from './useLandingPreviewData';

/** This show's own public page, drawn in the style being looked at. */
export default function ShowPagePreview({
  showId,
  style,
}: {
  showId: string;
  style: PremiumStyle;
}) {
  const { data, isLoading } = useLandingPreviewData(showId);
  if (!data) {
    return (
      <p className="text-base text-foreground">
        {isLoading ? 'Loading your show page…' : "We couldn't load your show page."}
      </p>
    );
  }
  return (
    <ScaledPage label={`Your show page in ${PREMIUM_STYLE_LABELS[style]}`}>
      <ShowPublicLanding
        key={style}
        {...data}
        show={{ ...data.show, style }}
        styleMode="manager-draft-preview"
        embedded
      />
    </ScaledPage>
  );
}
