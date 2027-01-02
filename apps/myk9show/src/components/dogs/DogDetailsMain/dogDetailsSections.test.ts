import { describe, it, expect } from 'vitest';
import {
  parseDogDetailsState,
  applyDogDetailsState,
  LEGACY_TAB_TO_SECTION_VIEW,
  isRecordsView,
} from './dogDetailsSections';

function params(query: string) {
  return new URLSearchParams(query);
}

describe('parseDogDetailsState', () => {
  it('defaults to Overview with no view when there is no state', () => {
    expect(parseDogDetailsState(params(''))).toEqual({ section: 'overview', view: null });
  });

  it('reads a valid section/view pair', () => {
    expect(parseDogDetailsState(params('section=records&view=training'))).toEqual({
      section: 'records',
      view: 'training',
    });
  });

  it('lands the old Titles statistics view on Results', () => {
    expect(parseDogDetailsState(params('section=titles&view=statistics'))).toEqual({
      section: 'results',
      view: null,
    });
  });

  // Bookmarks and shared links from the three-tab layout must still land.
  it.each([
    ['section=career', { section: 'shows', view: null }],
    ['section=career&view=competitions', { section: 'shows', view: null }],
    ['section=career&view=health', { section: 'shows', view: null }],
    ['section=career&view=titles', { section: 'titles', view: null }],
    ['section=career&view=statistics', { section: 'results', view: null }],
    ['view=titles&section=career&tab=pedigree', { section: 'titles', view: null }],
    ['tab=competitions', { section: 'shows', view: null }],
    ['tab=title-progress', { section: 'titles', view: null }],
    ['tab=statistics', { section: 'results', view: null }],
  ])('keeps the old link ?%s landing on %j', (query, expected) => {
    expect(parseDogDetailsState(params(query))).toEqual(expected);
  });

  it('falls back to the section default view when view is missing', () => {
    expect(parseDogDetailsState(params('section=records'))).toEqual({
      section: 'records',
      view: 'health',
    });
  });

  it('falls back to the section default view when view does not belong to the section', () => {
    expect(parseDogDetailsState(params('section=titles&view=health'))).toEqual({
      section: 'titles',
      view: null,
    });
  });

  it('rejects a Records view that does not exist', () => {
    expect(parseDogDetailsState(params('section=records&view=progress'))).toEqual({
      section: 'records',
      view: 'health',
    });
  });

  it('ignores an unrecognized section and falls back to Overview', () => {
    expect(parseDogDetailsState(params('section=bogus'))).toEqual({
      section: 'overview',
      view: null,
    });
  });

  it.each(Object.entries(LEGACY_TAB_TO_SECTION_VIEW))(
    'maps legacy tab=%s to %j',
    (legacyTab, expected) => {
      expect(parseDogDetailsState(params(`tab=${legacyTab}`))).toEqual(expected);
    }
  );

  it('ignores an unrecognized legacy tab and falls back to Overview', () => {
    expect(parseDogDetailsState(params('tab=nonsense'))).toEqual({
      section: 'overview',
      view: null,
    });
  });

  it('prefers section/view over a stale legacy tab param', () => {
    expect(parseDogDetailsState(params('tab=pedigree&section=titles'))).toEqual({
      section: 'titles',
      view: null,
    });
  });
});

describe('applyDogDetailsState', () => {
  it('clears section/view/tab params for Overview', () => {
    const result = applyDogDetailsState(params('section=titles&view=statistics&tab=old&foo=bar'), {
      section: 'overview',
      view: null,
    });
    expect(result.get('section')).toBeNull();
    expect(result.get('view')).toBeNull();
    expect(result.get('tab')).toBeNull();
    expect(result.get('foo')).toBe('bar');
  });

  it('sets section only when the view is the section default', () => {
    const result = applyDogDetailsState(params(''), { section: 'titles', view: null });
    expect(result.get('section')).toBe('titles');
    expect(result.get('view')).toBeNull();
  });

  it('sets section and view when the view is non-default', () => {
    const result = applyDogDetailsState(params(''), { section: 'records', view: 'training' });
    expect(result.get('section')).toBe('records');
    expect(result.get('view')).toBe('training');
  });

  it('strips a legacy tab param when applying new state', () => {
    const result = applyDogDetailsState(params('tab=health-records'), {
      section: 'records',
      view: 'training',
    });
    expect(result.get('tab')).toBeNull();
    expect(result.get('section')).toBe('records');
    expect(result.get('view')).toBe('training');
  });

  it('round-trips through parse', () => {
    const applied = applyDogDetailsState(params(''), { section: 'records', view: 'pedigree' });
    expect(parseDogDetailsState(applied)).toEqual({ section: 'records', view: 'pedigree' });
  });
});

describe('isRecordsView', () => {
  it('classifies records views', () => {
    expect(isRecordsView('health')).toBe(true);
    expect(isRecordsView(null)).toBe(false);
  });
});
