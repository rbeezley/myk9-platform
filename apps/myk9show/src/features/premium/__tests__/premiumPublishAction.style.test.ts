import { describe, expect, it } from 'vitest';
import { derivePremiumPublish, PREMIUM_UP_TO_DATE_REASON } from '../premiumPublishAction';
import type { PublishInfo } from '../usePublishInfo';

const published: PublishInfo = {
  publishedLocator: null,
  hasPublishedPremium: true,
  publishedPath: 'p.pdf',
  publishedAt: '2026-12-02T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  factsChanged: false,
  experienceIsPublished: true,
};

const derive = (info: PublishInfo) =>
  derivePremiumPublish({ info, infoState: 'ready', isBusy: false, showStaleBadge: true });

describe('publishing a style change (MYK9-3405)', () => {
  it('offers to republish when only the style differs', () => {
    expect(derive({ ...published, styleChanged: true }).action).toEqual({
      label: 'Republish premium',
    });
  });

  it('stays up to date when the style matches', () => {
    expect(derive({ ...published, styleChanged: false }).action.disabledReason).toBe(
      PREMIUM_UP_TO_DATE_REASON
    );
  });
});
