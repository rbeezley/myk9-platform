import { describe, expect, it } from 'vitest';

import { getSelectClassesHref } from '@/pages/secretary/selectClassesRoutes';

import { normalizeCockpitUrlState, writeCockpitUrlState } from '../cockpitRoutes';

describe('judge view in the address (MYK9-3662)', () => {
  it('keeps group=judge through the schedule rewriting its own address', () => {
    const state = normalizeCockpitUrlState(new URLSearchParams('group=judge'));
    const written = writeCockpitUrlState(new URLSearchParams(), { ...state, anchor: 'c1' });
    expect(written.get('group')).toBe('judge');
  });

  it('leaves Trial, the default, out of the address', () => {
    const state = normalizeCockpitUrlState(new URLSearchParams('group=nonsense'));
    expect(writeCockpitUrlState(new URLSearchParams(), state).has('group')).toBe(false);
  });

  it('lets a Select classes link open on the judge view', () => {
    expect(getSelectClassesHref('show-1', undefined, { groupBy: 'judge' })).toBe(
      '/shows/show-1?select=classes&group=judge'
    );
  });
});
