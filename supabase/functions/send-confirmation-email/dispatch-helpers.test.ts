import { describe, expect, it } from 'vitest';
import { deriveGazetteEditionLabel } from './dispatch-helpers';

describe('deriveGazetteEditionLabel', () => {
  it('returns null until a real edition source ships', () => {
    expect(deriveGazetteEditionLabel()).toBeNull();
  });
});
