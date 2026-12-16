import { describe, expect, it } from 'vitest';
import type { HandlerInfo } from '@/types/show-registration-types';
import { readDogHandler, writeHandlerToClasses } from './dogHandlerAssignments';

const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Owner', isOwner: true };

describe('dog handler assignments (MYK9-3094)', () => {
  it('applies one typed handler to every entry of the dog and no other dog', () => {
    const start = { 'd1|c1': owner, 'd1|c2': owner, 'd2|c1': owner };
    const next = writeHandlerToClasses(start, 'd1', ['c1', 'c2'], 'Sam Lee', owner);
    expect(next['d1|c1']).toEqual({ handlerId: '', handlerName: 'Sam Lee', isOwner: false });
    expect(next['d1|c2']).toEqual(next['d1|c1']);
    expect(next['d2|c1']).toBe(owner);
    expect(readDogHandler(next, 'd1', ['c1', 'c2'])).toEqual({
      sharedName: 'Sam Lee',
      mixed: false,
    });
  });

  it('lets one entry differ and reports the dog as mixed', () => {
    const all = writeHandlerToClasses({}, 'd1', ['c1', 'c2'], 'Sam Lee', owner);
    const next = writeHandlerToClasses(all, 'd1', ['c2'], 'Kim Ng', owner);
    expect(next['d1|c1']?.handlerName).toBe('Sam Lee');
    expect(next['d1|c2']?.handlerName).toBe('Kim Ng');
    expect(readDogHandler(next, 'd1', ['c1', 'c2'])).toEqual({ sharedName: '', mixed: true });
  });

  it('puts the owner back when the name is cleared, and keeps a trailing space', () => {
    const typed = writeHandlerToClasses({}, 'd1', ['c1'], 'Sam ', owner);
    expect(readDogHandler(typed, 'd1', ['c1']).sharedName).toBe('Sam ');
    const cleared = writeHandlerToClasses(typed, 'd1', ['c1'], '', owner);
    expect(cleared['d1|c1']).toBe(owner);
    expect(readDogHandler(cleared, 'd1', ['c1']).sharedName).toBe('');
  });
});
