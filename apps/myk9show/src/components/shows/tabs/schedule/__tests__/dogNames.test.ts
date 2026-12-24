import { describe, expect, it } from 'vitest';
import { dogNamesByClass } from '../useDogNamesByClass';

describe('dogNamesByClass', () => {
  const row = { id: 'e1', dog_id: 'd1', class_id: 'c1', entry_status: 'confirmed' };

  it('names a dog the viewer handles but does not own, from the entry itself', () => {
    const names = dogNamesByClass([{ ...row, dog_call_name: 'Scout' }], new Map());
    expect(names.get('c1')).toEqual(['Scout']);
  });

  it('falls back to the roster name when the entry carries none', () => {
    expect(dogNamesByClass([row], new Map([['d1', 'Willow']])).get('c1')).toEqual(['Willow']);
  });
});
