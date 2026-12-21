import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ALL_MONTHS_KEY, isMonthKey } from '@/components/shows/browse/monthScrubber.helpers';
import { RADIUS_OPTIONS } from '@/features/location/distance';
import { DISCIPLINE_MAP } from '@/pages/showBrowseDisciplineOptions';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';

/** The filters an exhibitor can keep as their usual Find Shows search (MYK9-3112). */
export type SavedBrowseSearch = Pick<
  ShowFilters,
  'discipline' | 'entryStatus' | 'radius' | 'month'
>;

const STORAGE_KEY = 'browse-shows-saved-search';
const ENTRY_STATUSES = ['all', 'open', 'closing_soon', 'closed'];

const NOTHING_SAVED: SavedBrowseSearch = {
  discipline: 'all',
  entryStatus: 'all',
  radius: 'all',
  month: ALL_MONTHS_KEY,
};

export function pickSavedFields(filters: ShowFilters): SavedBrowseSearch {
  return {
    discipline: filters.discipline,
    entryStatus: filters.entryStatus,
    radius: filters.radius,
    month: filters.month,
  };
}

export function isSameSavedSearch(a: SavedBrowseSearch, b: SavedBrowseSearch): boolean {
  return (
    a.discipline === b.discipline &&
    a.entryStatus === b.entryStatus &&
    a.radius === b.radius &&
    a.month === b.month
  );
}

/** Applying a saved search replaces the whole search: typed text and a club filter are cleared. */
export function applySavedSearch(prev: ShowFilters, saved: SavedBrowseSearch): ShowFilters {
  return { ...prev, search: '', club: 'all', ...saved };
}

/** True when every saved field is at its default, so there is nothing worth keeping. */
export function isEmptySavedSearch(search: SavedBrowseSearch): boolean {
  return isSameSavedSearch(search, NOTHING_SAVED);
}

/**
 * Reads the stored value defensively: an edited, stale or malformed value is
 * dropped field by field, so it can never put a filter in a state no chip shows.
 */
export function parseSavedSearch(raw: string | null): SavedBrowseSearch | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  const pick = (key: string, allowed: readonly string[], fallback: string): string =>
    typeof record[key] === 'string' && allowed.includes(record[key] as string)
      ? (record[key] as string)
      : fallback;
  const month =
    typeof record.month === 'string' && isMonthKey(record.month) ? record.month : ALL_MONTHS_KEY;
  const saved: SavedBrowseSearch = {
    discipline: pick('discipline', ['all', ...Object.keys(DISCIPLINE_MAP)], 'all'),
    entryStatus: pick('entryStatus', ENTRY_STATUSES, 'all'),
    radius: pick('radius', ['all', ...RADIUS_OPTIONS], 'all'),
    month,
  };
  return isEmptySavedSearch(saved) ? null : saved;
}

function readStored(): SavedBrowseSearch | null {
  try {
    return parseSavedSearch(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null; // localStorage unavailable (privacy mode)
  }
}

/** The exhibitor's saved Find Shows search, kept on this device only. */
export function useSavedBrowseSearch() {
  const [saved, setSaved] = useState<SavedBrowseSearch | null>(readStored);

  const save = useCallback((next: SavedBrowseSearch) => {
    if (isEmptySavedSearch(next)) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage full or unavailable: still usable for this visit.
    }
    setSaved(next);
  }, []);

  const forget = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to remove.
    }
    setSaved(null);
  }, []);

  return useMemo(() => ({ saved, save, forget }), [saved, save, forget]);
}

/** The link that opens Find Shows with the saved search applied (My Shows, MYK9-3294). */
export const SAVED_SEARCH_LINK = '/shows?use=saved-search';

/**
 * Applies the saved search once when Find Shows opens from `SAVED_SEARCH_LINK`, then drops the
 * parameter so a reload or a later filter change is not overridden.
 */
export function useApplySavedSearchFromLink(
  saved: SavedBrowseSearch | null,
  setFilters: (update: (prev: ShowFilters) => ShowFilters) => void
): void {
  const [searchParams, setSearchParams] = useSearchParams();
  const wanted = searchParams.get('use') === 'saved-search';
  useEffect(() => {
    if (!wanted) return;
    if (saved) setFilters(prev => applySavedSearch(prev, saved));
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('use');
        return next;
      },
      { replace: true }
    );
  }, [wanted, saved, setFilters, setSearchParams]);
}
