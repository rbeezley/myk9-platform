import { describe, expect, it } from 'vitest';
import { createMemoryRouter } from 'react-router-dom';
import { isVenueDisplayPath, VENUE_DISPLAY_ROUTE_PATHS } from './venueDisplayRoutes';
import { isSensitivePath } from './sensitiveRoutes';

const BOARD_URLS = [
  '/tv/show-1',
  '/tv/show-1/',
  '/TV/show-1',
  '/Tv/show-1',
  '/%74v/show-1',
  '/%54V/show-1',
];
const PERSONAL_URLS = [
  '/',
  '/my-entries',
  '/tvshows',
  '/TVshows',
  '/shows/tv/1',
  '/at-show',
  '/tv',
];

describe('isVenueDisplayPath', () => {
  it.each(BOARD_URLS)('treats %s as a venue display', path => {
    expect(isVenueDisplayPath(path)).toBe(true);
  });

  it.each(PERSONAL_URLS)('treats %s as a personal page', path => {
    expect(isVenueDisplayPath(path)).toBe(false);
  });

  it.each([...BOARD_URLS, ...PERSONAL_URLS])(
    'agrees with the router about whether %s renders the board',
    path => {
      const router = createMemoryRouter(
        [
          { path: VENUE_DISPLAY_ROUTE_PATHS[0], element: 'board' },
          { path: '*', element: 'other' },
        ],
        { initialEntries: [path] }
      );
      const routedToBoard = router.state.matches.some(
        match => match.route.path === VENUE_DISPLAY_ROUTE_PATHS[0]
      );
      expect(isVenueDisplayPath(path)).toBe(routedToBoard);
    }
  );

  it.each(BOARD_URLS)('keeps onboarding and update prompts off %s too', path => {
    expect(isSensitivePath(path)).toBe(true);
  });
});
