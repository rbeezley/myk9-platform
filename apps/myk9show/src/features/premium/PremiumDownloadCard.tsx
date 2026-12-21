import { AlertTriangle, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { usePremiumPublishControl } from './usePremiumPublishControl';
import { PREMIUM_CARD_ANCHOR } from '@/features/show-workbench/publishReadiness';
import { PREMIUM_UP_TO_DATE_REASON } from './premiumPublishAction';
import { openPublishedPremium } from './usePublishInfo';
import { UnpublishPremiumButton } from './UnpublishPremiumButton';
import type { ShowStyle } from '@/features/registries';
import { PREMIUM_STYLE_LABELS } from '@/types/premium-types';
import { PublishStateChip } from '@/components/shows/about/detailsStyles';

// `scroll-mt-20` only. The `target:ring-*` classes that used to live here could
// never fire: the one link that carried `#setup-publish-premium` was a router
// `<Link>`, and a `pushState` is not fragment navigation, so `:target` never
// matched. That link is gone -- the header Actions item runs this card's own
// flow directly now -- so the dead styling goes with it (MYK9-630 round 4).
const ANCHOR_CLASS = 'scroll-mt-20';

interface PremiumDownloadCardProps {
  showId: string;
  /** True only after the show-management scope resolves for this show. */
  canManageShow: boolean;
  /**
   * When true, render the "published premium is older than your latest changes" line to
   * nudge a re-publish. Only shown to people who can manage the show; for
   * exhibitors the staleness signal is internal noise.
   */
  showStaleBadge?: boolean;
  /** Entries made so far; the unpublish confirmation says they are not affected. */
  entryCount?: number | null | undefined;
  /** The show's presentation style; shown as a line so the secretary can see which one is set. */
  showStyle?: ShowStyle;
}

function PublishFailureNotice({
  message,
  onRetry,
  disabled,
}: {
  message: string;
  onRetry: () => void;
  disabled: boolean;
}) {
  return (
    <Alert variant="destructive" className="w-full flex items-center justify-between gap-3">
      <AlertDescription>{message}</AlertDescription>
      {/* `touch` rather than sm plus a min-h-[44px] override: same floor, but it
          also grows to 48px on tablet as docs/INTENT.md 3 prefers, and the size
          lives in the variant where the rule can see it. */}
      <Button
        type="button"
        size="touch"
        variant="outline"
        className="shrink-0"
        onClick={onRetry}
        disabled={disabled}
      >
        Try again
      </Button>
    </Alert>
  );
}

export function PremiumDownloadCard({
  showId,
  canManageShow,
  showStaleBadge = false,
  entryCount,
  showStyle,
}: PremiumDownloadCardProps) {
  // Read, derivation and flow all come from one hook, because the header
  // Actions menu offers the SAME publish from every section and the two must
  // never disagree about whether it is on offer or what it is called.
  const {
    run: handleGenerateAndPublish,
    isBusy,
    publishFailed,
    failureMessage,
    info,
    hasPublishedPremium,
    stale,
    landingUnpublished,
    needsRepublish,
    action,
    infoState,
  } = usePremiumPublishControl(showId, showStaleBadge, canManageShow);
  const activeShowId = useRef(showId);
  useEffect(() => {
    activeShowId.current = showId;
  }, [showId]);
  const [downloadState, setDownloadState] = useState<{
    showId: string;
    isDownloading: boolean;
    failed: boolean;
  } | null>(null);
  const isDownloading = downloadState?.showId === showId && downloadState.isDownloading;
  const downloadFailed = downloadState?.showId === showId && downloadState.failed;
  const publishedAt = info?.publishedAt;

  const downloadPublishedPremium = async () => {
    const downloadShowId = showId;
    setDownloadState({ showId: downloadShowId, isDownloading: true, failed: false });
    const opened = await openPublishedPremium(downloadShowId);
    if (activeShowId.current === downloadShowId) {
      setDownloadState({ showId: downloadShowId, isDownloading: false, failed: !opened });
    }
  };

  const publishedLabel = publishedAt
    ? new Date(publishedAt).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '';

  return (
    // MYK9-3253: a row of Details' Publishing and sharing list, not a card of its own.
    <div
      id={PREMIUM_CARD_ANCHOR}
      className={cn('flex flex-wrap items-center gap-4 p-4', ANCHOR_CLASS)}
    >
      {publishFailed && (
        <PublishFailureNotice
          message={failureMessage}
          onRetry={handleGenerateAndPublish}
          disabled={isBusy || action.disabledReason !== undefined}
        />
      )}
      {!hasPublishedPremium ? (
        <>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Premium list</h3>
              {/* Only a read that answered may say "Not published"; loading or offline says why. */}
              {infoState === 'ready' && <PublishStateChip published={false} />}
            </div>
            {infoState !== 'ready' && (
              <p className="mt-0.5 text-xs text-muted-foreground">{action.disabledReason}</p>
            )}
            {showStyle && (
              <p className="text-xs text-muted-foreground">
                Draft style: {PREMIUM_STYLE_LABELS[showStyle] ?? showStyle}
              </p>
            )}
          </div>
          {/* size="touch": publishing the premium is a PRIMARY action, which
              docs/INTENT.md § 3 never permits below the 44px floor. */}
          <div className="flex min-w-0 max-w-full flex-col items-start gap-1">
            <Button
              size="touch"
              className="h-auto max-w-full whitespace-normal text-center"
              onClick={handleGenerateAndPublish}
              disabled={action.disabledReason !== undefined}
              {...(action.disabledReason ? { title: action.disabledReason } : {})}
            >
              <Upload className="h-4 w-4 mr-2" />
              {action.label}
            </Button>
            {action.disabledReason && (
              <span className="text-sm text-muted-foreground">{action.disabledReason}</span>
            )}
          </div>
          {/* The announcement can outlive the document (a club link replaced the PDF), and it
              must be possible to take it down without publishing another document first. */}
          {canManageShow && info?.experienceIsPublished === true && (
            <UnpublishPremiumButton showId={showId} entryCount={entryCount} disabled={isBusy} />
          )}
        </>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Premium list</h3>
              <PublishStateChip published />
              {stale ? (
                <span className="inline-flex items-center gap-1 text-xs text-warning ">
                  <AlertTriangle className="h-3 w-3" />
                  The published premium is older than your latest changes.
                </span>
              ) : landingUnpublished ? (
                <span className="inline-flex items-center gap-1 text-xs text-warning ">
                  <AlertTriangle className="h-3 w-3" />
                  Landing page not published
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Premium PDF published {publishedLabel}
            </p>
            {showStyle && (
              <p className="text-xs text-muted-foreground">
                Draft style: {PREMIUM_STYLE_LABELS[showStyle] ?? showStyle}
              </p>
            )}
          </div>
          {(needsRepublish ||
            (action.disabledReason !== undefined &&
              action.disabledReason !== PREMIUM_UP_TO_DATE_REASON)) && (
            <div className="flex min-w-0 max-w-full flex-col items-start gap-1">
              <Button
                size="touch"
                className="h-auto max-w-full whitespace-normal text-center"
                onClick={handleGenerateAndPublish}
                disabled={action.disabledReason !== undefined}
                {...(action.disabledReason ? { title: action.disabledReason } : {})}
              >
                <Upload className="h-4 w-4 mr-2" />
                {action.label}
              </Button>
              {action.disabledReason && (
                <span className="text-sm text-muted-foreground">{action.disabledReason}</span>
              )}
            </div>
          )}
          <Button
            type="button"
            size="touch"
            variant="outline"
            className="h-auto max-w-full whitespace-normal text-center"
            onClick={downloadPublishedPremium}
            disabled={isDownloading}
          >
            {isDownloading ? 'Preparing PDF…' : 'Download PDF'}
          </Button>
          {canManageShow && (
            <UnpublishPremiumButton showId={showId} entryCount={entryCount} disabled={isBusy} />
          )}
          {downloadFailed && (
            <p role="alert" className="basis-full text-sm text-destructive">
              Couldn't prepare the premium PDF. Try again.
            </p>
          )}
        </>
      )}
    </div>
  );
}
