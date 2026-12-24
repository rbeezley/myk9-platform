import { describe, expect, it } from 'vitest';
import {
  resolveRetiredExhibitorTab,
  EXHIBITOR_SHOW_TABS,
  LEGACY_SHOW_TAB_PARAM_REDIRECTS,
  MANAGER_SHOW_TABS,
  SHOW_MANAGEMENT_SECTIONS,
  SHOW_TABS,
  resolveLegacyTabTarget,
} from '@/routes/showManagementSections';
import { resolveShowSectionAdmission } from '@/routes/showSectionAdmission';
import {
  allowedExhibitorTabIds,
  buildShowDetailTabDefs,
  buildShowManagementTabDefs,
} from '@/pages/ShowDetailsPage.tabDefs';

/**
 * Phases 1a and 1b of docs/plan-one-show-page.md: one audience-annotated tab list
 * drives both strips and the route guard; the exhibitor's strip is My Entries,
 * Schedule, Results and Show Info.
 */
const tabInput = {
  isAuthenticated: true,
  submittedEntryHistoryCount: 3,
  submittedEntryProjectionIsReady: true,
  resultsCount: 4,
};

describe('SHOW_TABS audience', () => {
  it('gives every tab an audience', () => {
    for (const tab of SHOW_TABS) expect(['manager', 'exhibitor']).toContain(tab.audience);
  });

  it('the exhibitor sees My Entries, Schedule, Results, Show Info and no manager tab', () => {
    const tabs = buildShowDetailTabDefs(tabInput);
    expect(tabs.map(tab => tab.label)).toEqual(['My Entries', 'Schedule', 'Results', 'Show Info']);
    expect(tabs.map(tab => tab.id)).toEqual(['my-entries', 'schedule', 'results', 'info']);
    expect(tabs.map(tab => tab.label)).not.toEqual(
      expect.arrayContaining(['Show Desk', 'Entry Forms', 'Finish', 'Reports'])
    );
  });

  it('the secretary sees Show Desk, Needs Attention, Entry Forms, Finish, Reports, Details', () => {
    expect(buildShowManagementTabDefs().map(tab => tab.label)).toEqual([
      'Show Desk',
      'Needs Attention',
      'Entry Forms',
      'Finish',
      'Reports',
      'Details',
    ]);
  });

  it('a signed-out visitor is not offered My Entries', () => {
    expect(allowedExhibitorTabIds(false)).toEqual(['schedule', 'results', 'info']);
    expect(allowedExhibitorTabIds(true)).toEqual(['my-entries', 'schedule', 'results', 'info']);
  });

  it.each([
    ['overview', '', 'info', ''],
    ['details', '', 'info', ''],
    ['details', '#classes', 'schedule', '#classes'],
    ['details', '#trials', 'schedule', '#trials'],
    ['overview', '#classes', 'schedule', '#classes'],
    ['trials', '', 'schedule', '#trials'],
    ['classes', '', 'schedule', '#classes'],
    [null, '#classes', 'schedule', '#classes'],
    [null, '#trials', 'schedule', '#trials'],
  ])('sends ?tab=%s%s to %s%s', (tab, hash, landedTab, landedHash) => {
    expect(resolveRetiredExhibitorTab(tab, hash)).toEqual({ tab: landedTab, hash: landedHash });
  });

  it.each([
    [null, ''],
    [null, '#ring'],
    ['my-entries', ''],
    ['schedule', '#classes'],
    ['info', ''],
    ['results', ''],
  ])('leaves ?tab=%s%s alone', (tab, hash) => {
    expect(resolveRetiredExhibitorTab(tab, hash)).toBeUndefined();
  });

  it('both strips come from the one list', () => {
    expect([...MANAGER_SHOW_TABS, ...EXHIBITOR_SHOW_TABS]).toHaveLength(SHOW_TABS.length);
  });

  it('every section route names the manager audience, so the exhibitor is not admitted to one', () => {
    expect(SHOW_MANAGEMENT_SECTIONS.map(section => section.audience)).toEqual([
      'manager',
      'manager',
      'manager',
      'manager',
      'manager',
    ]);
  });
});

describe('resolveShowSectionAdmission', () => {
  const viewer = { signedIn: true, canManage: false, exhibitorAdmitted: false };

  it('keeps the public results page for a signed-out visitor on /results', () => {
    expect(
      resolveShowSectionAdmission({
        section: 'results',
        audience: 'manager',
        viewer: { ...viewer, signedIn: false },
      })
    ).toBe('public-results');
  });

  it.each(['attention', 'entries', 'reports', 'about'] as const)(
    'sends a signed-out visitor on /%s to the front page',
    section => {
      expect(
        resolveShowSectionAdmission({
          section,
          audience: 'manager',
          viewer: { ...viewer, signedIn: false },
        })
      ).toBe('front-page');
    }
  );

  it('admits a manager to a manager section', () => {
    expect(
      resolveShowSectionAdmission({
        section: 'reports',
        audience: 'manager',
        viewer: { ...viewer, canManage: true },
      })
    ).toBe('admit');
  });

  it('bounces an admitted exhibitor from a manager section', () => {
    expect(
      resolveShowSectionAdmission({
        section: 'reports',
        audience: 'manager',
        viewer: { ...viewer, exhibitorAdmitted: true },
      })
    ).toBe('front-page');
  });

  it('admits an admitted exhibitor to a section that names the exhibitor audience', () => {
    expect(
      resolveShowSectionAdmission({
        section: 'about',
        audience: 'exhibitor',
        viewer: { ...viewer, exhibitorAdmitted: true },
      })
    ).toBe('admit');
  });

  it('sends a signed-in visitor with no entries, history or staff access to the front page', () => {
    expect(resolveShowSectionAdmission({ section: 'about', audience: 'exhibitor', viewer })).toBe(
      'front-page'
    );
  });
});

describe('legacy ?tab= destinations', () => {
  it('?tab=classes goes to Show Desk with select=classes for a manager', () => {
    expect(resolveLegacyTabTarget('manager', 'classes')).toEqual({
      path: '',
      search: { select: 'classes' },
    });
  });

  it.each(Object.keys(LEGACY_SHOW_TAB_PARAM_REDIRECTS))(
    'an exhibitor stays on the ?tab=%s strip (no redirect)',
    tab => {
      expect(resolveLegacyTabTarget('exhibitor', tab)).toBeUndefined();
    }
  );

  it('every exhibitor strip id is a tab the exhibitor can open', () => {
    expect(allowedExhibitorTabIds(true)).toEqual(EXHIBITOR_SHOW_TABS.map(tab => tab.id));
  });
});
