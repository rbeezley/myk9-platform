/**
 * MYK9-2644: every public landing style says "Pre-entry only" in place of a day-of fee when the
 * show takes no day-of entries, and never prints "$0" for a day-of fee of 0. Renders the REAL pages.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import type { PremiumStyle } from '@/types/premium-types';

interface PageProps {
  show: Show;
  trial: Trial;
  allTrials: Trial[];
}

const STYLES = Object.entries(STYLED_LANDING_BY_STYLE) as Array<
  [PremiumStyle, ComponentType<PageProps>]
>;

const baseShow = {
  id: '6f1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f',
  name: 'Heartland Scent Work Classic',
  organization: 'Heartland Dog Club',
  preEntryFee: 32,
  dayOfShowFee: 47,
} as unknown as Show;

const trial = {
  id: 'trial-1',
  showId: baseShow.id,
  showName: baseShow.name,
  trialDate: '2026-08-01',
  trialNumber: 'Trial 1',
  status: 'no-status',
} as unknown as Trial;

describe.each(STYLES)('%s landing day-of entries (MYK9-2644)', (_style, Page) => {
  beforeEach(() => {
    mockViewportWidth(1280);
  });

  it('says pre-entry only, and prints no day-of fee, when the show takes no day-of entries', () => {
    const show = { ...baseShow, acceptsDayOfEntries: false } as Show;
    const { container } = render(<Page show={show} trial={trial} allTrials={[trial]} />);
    const text = container.textContent ?? '';
    expect(text).toMatch(/pre-entry only/i);
    expect(text).toMatch(/no day-of-show entries/i);
    expect(text).toMatch(/\$\s*32(\.00)?/);
    expect(text).not.toMatch(/\$\s*47(\.00)?/);
    // The policy is not a price: no unit text hangs off it, only the real fee keeps its unit.
    const units = (value: string) => (value.match(/per dog/gi) ?? []).length;
    const priceOnly = { ...baseShow, dayOfShowFee: undefined } as unknown as Show;
    const baseline = render(<Page show={priceOnly} trial={trial} allTrials={[trial]} />);
    expect(units(text)).toBeLessThanOrEqual(units(baseline.container.textContent ?? ''));
  });

  it('prints no "$0" day-of fee when the show takes day-of entries but has no fee for them', () => {
    const show = { ...baseShow, acceptsDayOfEntries: true, dayOfShowFee: '0' } as unknown as Show;
    const { container } = render(<Page show={show} trial={trial} allTrials={[trial]} />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/pre-entry only/i);
    expect(text).not.toMatch(/day[- ]of[^$]{0,40}\$\s*0/i);
    expect(text).not.toMatch(/\$\s*0(\.00)?(?!\d)/);
  });
});
