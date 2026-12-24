import { describe, it, expect } from 'vitest';
import { getAtShowUrl } from './passcodes';

describe('getAtShowUrl', () => {
  it('carries the code', () => {
    expect(getAtShowUrl('eh2p9')).toBe('https://myk9show.com/at-show?code=eh2p9');
  });

  it('opens the empty sign-in form with no code', () => {
    expect(getAtShowUrl()).toBe('https://myk9show.com/at-show');
  });
});
