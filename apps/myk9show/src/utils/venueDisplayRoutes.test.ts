import { describe, expect, it } from 'vitest';
import { isVenueDisplayPath } from './venueDisplayRoutes';

describe('isVenueDisplayPath', () => {
  it.each(['/tv/show-1', '/tv/show-1/', '/tv', '/TV/show-1', '/Tv/show-1'])(
    'treats %s as a venue display',
    path => {
      expect(isVenueDisplayPath(path)).toBe(true);
    }
  );

  it.each(['/', '/my-shows', '/tvshows', '/TVshows', '/shows/tv/1', '/at-show'])(
    'treats %s as a personal page',
    path => {
      expect(isVenueDisplayPath(path)).toBe(false);
    }
  );
});
