import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/utils/testUtils';
import {
  needsVenueDisplayReload,
  useVenueDisplayDocumentBoundary,
} from './useVenueDisplayDocumentBoundary';

describe('needsVenueDisplayReload', () => {
  it('reloads when an in-app link opened the board from a personal page', () => {
    expect(needsVenueDisplayReload('/tv/show-1', '/admin/help')).toBe(true);
  });

  it('reloads when an in-app move leaves a board-loaded document', () => {
    expect(needsVenueDisplayReload('/shows', '/TV/show-1')).toBe(true);
  });

  it('stays put when the document was loaded at the board', () => {
    expect(needsVenueDisplayReload('/tv/show-1', '/tv/show-1')).toBe(false);
    expect(needsVenueDisplayReload('/tv/show-2', '/tv/show-1')).toBe(false);
  });

  it('stays put between personal pages, or when the load address is unknown', () => {
    expect(needsVenueDisplayReload('/shows', '/my-entries')).toBe(false);
    expect(needsVenueDisplayReload('/tv/show-1', null)).toBe(false);
  });
});

describe('useVenueDisplayDocumentBoundary', () => {
  const replace = vi.fn();
  const originalLocation = window.location;

  function loadDocumentAt(path: string) {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { name: `https://myk9show.com${path}` } as PerformanceEntry,
    ]);
  }

  function setCurrentHref(path: string) {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: `https://myk9show.com${path}`, replace },
    });
  }

  beforeEach(() => {
    replace.mockReset();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    window.sessionStorage.clear();
  });

  it('reloads at the board address after an in-app move onto the board', () => {
    loadDocumentAt('/admin/help');
    setCurrentHref('/tv/show-1');
    renderHook(() => useVenueDisplayDocumentBoundary('/tv/show-1'));
    expect(replace).toHaveBeenCalledWith('https://myk9show.com/tv/show-1');
  });

  it('does not reload a board that was loaded directly', () => {
    loadDocumentAt('/tv/show-1');
    setCurrentHref('/tv/show-1');
    renderHook(() => useVenueDisplayDocumentBoundary('/tv/show-1'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('reloads only once per address if the browser keeps the old load address', () => {
    loadDocumentAt('/admin/help');
    setCurrentHref('/tv/show-1');
    renderHook(() => useVenueDisplayDocumentBoundary('/tv/show-1'));
    renderHook(() => useVenueDisplayDocumentBoundary('/tv/show-1'));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('keeps the running app when offline, where the board address cannot load', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    loadDocumentAt('/admin/help');
    setCurrentHref('/tv/show-1');
    renderHook(() => useVenueDisplayDocumentBoundary('/tv/show-1'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('clears the loop guard once the document and route agree', () => {
    window.sessionStorage.setItem('myk9:venue-display-reload', 'https://myk9show.com/tv/show-1');
    loadDocumentAt('/shows');
    setCurrentHref('/shows');
    renderHook(() => useVenueDisplayDocumentBoundary('/shows'));
    expect(window.sessionStorage.getItem('myk9:venue-display-reload')).toBeNull();
  });
});
