import { describe, expect, it } from 'vitest';
import { UNRESOLVED_TIE_LABEL, isUnresolvedTie } from './unresolvedTie';

describe('unresolved ribbon tie', () => {
  it('words the tie and the flip it needs, with no place number', () => {
    expect(UNRESOLVED_TIE_LABEL).toBe('Tied · coin flip needed');
  });

  it('is unresolved only until the flip is recorded (the marker is dropped)', () => {
    expect(isUnresolvedTie('unresolved')).toBe(true);
    expect(isUnresolvedTie(null)).toBe(false);
    expect(isUnresolvedTie(undefined)).toBe(false);
  });

  it('a shared tie below the ribbons needs no flip', () => {
    expect(isUnresolvedTie('shared')).toBe(false);
  });
});
