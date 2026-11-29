/**
 * MYK9-2610: a populated roster counts entries, never runs, in every style that labels it, and
 * says nothing about a limit when the show has none. Renders each style's RosterSection with a
 * fixed count, so the assertion sees the visible 5 and the style's own copy.
 */
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { RosterSection as MonogramRoster } from '@/features/monogram/landing/sections/RosterSection';
import { RosterSection as BannerRoster } from '@/features/banner/landing/sections/RosterSection';
import { RosterSection as PosterRoster } from '@/features/poster/landing/sections/RosterSection';
import { RosterSection as GazetteRoster } from '@/features/gazette/landing/sections/RosterSection';
import { RosterSection as MagazineRoster } from '@/features/magazine/landing/sections/RosterSection';
import { RosterSection as HeritageRoster } from '@/features/heritage/landing/sections/RosterSection';
import { RosterSection as FieldGuideRoster } from '@/features/fieldGuide/landing/sections/RosterSection';

type Roster = ComponentType<Record<string, unknown>>;

const base = {
  entryCount: 5,
  journeySteps: [],
  timezone: 'America/Chicago',
  volumeRoman: 'I',
  flag: '#c00',
  flagText: '#900',
  flagBright: '#f33',
  entryOpenDate: '2026-11-01',
  entryCloseDate: '2026-12-30',
};

/** The copy each style prints under a populated, capped roster (null: the style prints none). */
const STYLES: Array<[string, Roster, string | null]> = [
  ['monogram', MonogramRoster as unknown as Roster, null],
  ['banner', BannerRoster as unknown as Roster, null],
  ['poster', PosterRoster as unknown as Roster, null],
  ['gazette', GazetteRoster as unknown as Roster, 'entries claimed at this hour'],
  ['magazine', MagazineRoster as unknown as Roster, 'entries claimed at this hour'],
  ['heritage', HeritageRoster as unknown as Roster, 'entries claimed at this hour'],
  ['fieldGuide', FieldGuideRoster as unknown as Roster, 'entries claimed'],
];

function rosterText(Roster: Roster, props: Record<string, unknown>): string {
  const { container } = render(<Roster {...base} {...props} />);
  return (container.textContent ?? '').toLowerCase();
}

describe.each(STYLES)('%s roster counts entries (MYK9-2610)', (_style, Roster, copy) => {
  it('shows the count and the limit, and never says runs', () => {
    const text = rosterText(Roster, { entryLimit: 40 });
    expect(text).toContain('5');
    expect(text).toContain('40');
    expect(text).not.toMatch(/\bruns\b/);
    if (copy) expect(text).toContain(copy);
  });
});

describe('gazette roster without a limit', () => {
  it('says entries received, not runs', () => {
    const text = rosterText(GazetteRoster as unknown as Roster, { entryLimit: null });
    expect(text).toContain('5');
    expect(text).toContain('entries received');
    expect(text).not.toMatch(/\bruns\b/);
  });
});
