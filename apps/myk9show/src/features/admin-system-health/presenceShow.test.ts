import { describe, it, expect } from 'vitest';
import { showIdFromPath } from './presenceShow';

const ID = '0b6f7c8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

describe('showIdFromPath', () => {
  it.each([`/shows/${ID}`, `/at-show/${ID}/dogs`, `/tv/${ID}`, `/shows/${ID}/trials/x`])(
    'finds the show in %s',
    path => expect(showIdFromPath(path)).toBe(ID)
  );
  it.each(['/', '/shows', '/shows/browse', '/at-show', `/clubs/${ID}`, `/shows/${ID}x`])(
    'finds none in %s',
    path => expect(showIdFromPath(path)).toBeNull()
  );
});
