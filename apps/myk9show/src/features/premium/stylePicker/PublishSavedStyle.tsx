import { Button } from '@/components/ui/button';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import {
  premiumPublishStateFor,
  usePremiumPublishStore,
} from '@/features/premium/useGenerateAndPublishPremium';
import { usePremiumPublishControl } from '@/features/premium/usePremiumPublishControl';

interface PublishSavedStyleProps {
  showId: string;
  style: PremiumStyle;
  published: PremiumStyle;
  /** The club publishes its own premium file, so this dialog must not replace it. */
  ownPremium: boolean;
  onDone: () => void;
}

/** Shown after a save that exhibitors cannot see yet: publish now, or later. */
export function PublishSavedStyle({
  showId,
  style,
  published,
  ownPremium,
  onDone,
}: PublishSavedStyleProps) {
  const { run, isBusy, publishFailed, failureMessage, action } = usePremiumPublishControl(
    showId,
    true,
    true
  );

  const publish = async () => {
    await run();
    if (!premiumPublishStateFor(usePremiumPublishStore.getState().byShowId, showId).failed) {
      onDone();
    }
  };

  return (
    <div className="mx-auto w-full max-w-xl overflow-y-auto p-6">
      <h3 className="text-xl font-semibold text-foreground">
        {PREMIUM_STYLE_LABELS[style]} is saved
      </h3>
      <p className="mt-3 text-base text-foreground">
        Your premium list is already published, so{' '}
        <strong>exhibitors still see {PREMIUM_STYLE_LABELS[published]}</strong>.
      </p>
      <p className="mt-2 text-base text-foreground">
        {ownPremium
          ? 'To change what they see, publish your show again from Show details.'
          : 'Publishing updates your show page and premium list, including any other changes you have made to the show.'}
      </p>
      {publishFailed && (
        <p role="alert" className="mt-3 text-base text-destructive">
          {failureMessage}
        </p>
      )}
      {!ownPremium && action.disabledReason && (
        <p className="mt-3 text-base text-foreground">{action.disabledReason}</p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        {!ownPremium && (
          <Button
            type="button"
            size="touch"
            disabled={isBusy || action.disabledReason !== undefined}
            onClick={() => void publish()}
          >
            {isBusy ? 'Publishing…' : 'Publish changes now'}
          </Button>
        )}
        <Button type="button" size="touch" variant="outline" disabled={isBusy} onClick={onDone}>
          {ownPremium ? 'Done' : 'Publish later'}
        </Button>
      </div>
    </div>
  );
}
