/**
 * F4/F12 — the deep link that lets a class surface hand the secretary to the one place
 * that owns the show's judge roster.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHOW_EDIT_TAB,
  SHOW_EDIT_TABS,
  SHOW_EDIT_TAB_PARAM,
  SHOW_EDIT_FOCUS_TARGETS,
  getShowEditHref,
  getShowEntryDatesHref,
  getShowOwnPremiumHref,
  normalizeShowEditFocus,
  getShowJudgesHref,
  getShowWaitlistSettingsHref,
  normalizeShowEditTab,
} from '../showEditRoutes';

describe('getShowJudgesHref', () => {
  it('opens the Edit panel on the Judges tab', () => {
    const href = getShowJudgesHref('show-1');

    // `edit=true` is the existing convention ShowManagementShell already reads.
    expect(href).toContain('/shows/show-1');
    expect(href).toContain('edit=true');
    expect(href).toContain(`${SHOW_EDIT_TAB_PARAM}=judges`);
  });

  it('opens the Edit panel on the Venue, rules & features tab', () => {
    const href = getShowEditHref('show-1', 'venue');
    expect(href).toBe(`/shows/show-1?edit=true&${SHOW_EDIT_TAB_PARAM}=venue`);
    expect(normalizeShowEditTab('venue')).toBe('venue');
  });

  it('places entry limits, venue and waitlist between fees and premium', () => {
    expect(SHOW_EDIT_TABS).toEqual([
      'basic',
      'trials',
      'personnel',
      'judges',
      'fees',
      'limits',
      'venue',
      'waitlist',
      'premium',
    ]);
  });

  it('omits the tab param for the default tab, keeping existing links byte-identical', () => {
    expect(getShowEditHref('show-1')).toBe('/shows/show-1?edit=true');
    expect(getShowEditHref('show-1', DEFAULT_SHOW_EDIT_TAB)).toBe('/shows/show-1?edit=true');
  });
});

describe('normalizeShowEditTab', () => {
  it.each([...SHOW_EDIT_TABS])('accepts the real tab %s', tab => {
    expect(normalizeShowEditTab(tab)).toBe(tab);
  });

  it.each([null, undefined, '', 'nope', 'JUDGES', '../etc'])(
    'falls back to the default for %s',
    raw => {
      // The value comes from a URL anyone can edit, and Tabs given a value with no
      // matching TabsContent renders an empty panel — which reads as a broken editor,
      // not as a bad link.
      expect(normalizeShowEditTab(raw)).toBe(DEFAULT_SHOW_EDIT_TAB);
    }
  );

  it('names a tab that ShowEditForm actually renders', () => {
    // A typo here would produce a link that opens the panel on nothing at all.
    expect(SHOW_EDIT_TABS).toContain('judges');
  });
});

describe('focus deep links (MYK9-2836, MYK9-2837)', () => {
  it('opens Basic Info at the entry dates', () => {
    expect(getShowEntryDatesHref('show-1')).toBe('/shows/show-1?edit=true&editFocus=entry-dates');
  });

  it('opens Venue, rules & features at the "We publish our own premium list" switch', () => {
    expect(getShowOwnPremiumHref('show-1')).toBe(
      '/shows/show-1?edit=true&editTab=premium&editFocus=own-premium'
    );
  });

  it('keeps a link with no focus byte-identical', () => {
    expect(getShowEditHref('show-1', 'venue')).toBe('/shows/show-1?edit=true&editTab=venue');
  });

  it.each([null, undefined, '', 'nope', 'toString', '__proto__'])(
    'ignores an unknown focus %s',
    raw => {
      expect(normalizeShowEditFocus(raw)).toBeNull();
    }
  );

  it.each(Object.keys(SHOW_EDIT_FOCUS_TARGETS))('accepts %s', key => {
    expect(normalizeShowEditFocus(key)).toBe(key);
  });
});

describe('getShowWaitlistSettingsHref (MYK9-3185)', () => {
  it('opens the Edit panel on the Waitlist & draw tab', () => {
    expect(getShowWaitlistSettingsHref('show-1')).toBe('/shows/show-1?edit=true&editTab=waitlist');
    expect(normalizeShowEditTab('waitlist')).toBe('waitlist');
  });
});
