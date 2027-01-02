import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  applyDogDetailsState,
  parseDogDetailsState,
  type DogDetailsSection,
  type DogDetailsSectionState,
  type DogDetailsView,
} from './dogDetailsSections';

/**
 * Link to a section that keeps the rest of the address (the dog list's filters).
 * Pair it with `replace`, as the tabs do.
 */
export function useDogSectionHref(
  section: DogDetailsSection,
  view: DogDetailsView | null = null
): string {
  const [searchParams] = useSearchParams();
  return `?${applyDogDetailsState(searchParams, { section, view }).toString()}`;
}

/**
 * URL-synced tab and secondary-view state for Dog Details.
 * Wraps the pure dogDetailsSections model around react-router search params
 * so legacy `tab=` links, Back/Forward, refresh, and copied deep links all
 * resolve to a valid section/view.
 */
export function useDogDetailsNavigation(): {
  state: DogDetailsSectionState;
  setSection: (section: DogDetailsSection) => void;
  setView: (view: DogDetailsView) => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();

  const state = useMemo(() => parseDogDetailsState(searchParams), [searchParams]);

  const setSection = useCallback(
    (section: DogDetailsSection) => {
      // Replace, never push (owner decision 5): Back from a section leaves the dog.
      setSearchParams(prev => applyDogDetailsState(prev, { section, view: null }), {
        replace: true,
      });
    },
    [setSearchParams]
  );

  const setView = useCallback(
    (view: DogDetailsView) => {
      setSearchParams(prev => applyDogDetailsState(prev, { section: state.section, view }), {
        replace: true,
      });
    },
    [setSearchParams, state.section]
  );

  return { state, setSection, setView };
}
