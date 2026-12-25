import { ExternalLink } from 'lucide-react';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import { styleImage } from './catalog';
import { useStylePremiumPdf } from './useStylePremiumPdf';

/**
 * The premium list in one style. A computer shows this show's real PDF; a phone, whose browser
 * cannot draw a PDF inside a page, shows the sample cover and a button to open the real one.
 */
export default function PremiumListPreview({
  showId,
  style,
  ownPremium = false,
}: {
  showId: string | undefined;
  style: PremiumStyle;
  /** The club publishes its own premium file, which no style changes. */
  ownPremium?: boolean | undefined;
}) {
  const online = useIsOnline();
  const canEmbed = useMediaQuery('(min-width: 768px) and (pointer: fine)', true);
  const live = Boolean(showId) && online && !ownPremium;
  const { url, failed } = useStylePremiumPdf(showId ?? '', style, live);
  const name = PREMIUM_STYLE_LABELS[style];

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-foreground" role="status">
          {ownPremium
            ? 'Sample only. You publish your own premium list, which the style does not change.'
            : !showId
              ? 'Sample cover. Your own premium list appears here after you save the show.'
              : !online
                ? 'Sample cover. Reconnect to see your own premium list.'
                : failed
                  ? "We couldn't build your premium list just now. This is a sample cover."
                  : url && canEmbed
                    ? `Your premium list in ${name}.`
                    : url
                      ? `Sample cover in ${name}. Open full PDF to see yours.`
                      : 'Building your premium list…'}
        </p>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border px-4 text-base font-medium text-foreground hover:bg-muted"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Open full PDF
          </a>
        )}
      </div>
      {url && canEmbed ? (
        <iframe
          src={url}
          title={`Premium list in ${name}`}
          className="min-h-0 w-full flex-1 rounded-md border border-border"
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <img
            src={styleImage(style, 'premium')}
            alt={`Sample premium list cover in ${name}`}
            className="mx-auto w-full max-w-md rounded-md border border-border"
          />
        </div>
      )}
    </div>
  );
}
