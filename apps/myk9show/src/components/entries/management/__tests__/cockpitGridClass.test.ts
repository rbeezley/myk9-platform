import { describe, expect, it } from 'vitest';
import { cockpitGridClass } from '../cockpitGridClass';

describe('cockpitGridClass (MYK9-2962)', () => {
  it('pins the compact grid to one shrinkable column so an open form cannot widen the page', () => {
    const classes = cockpitGridClass(true).split(' ');
    expect(classes).toContain('grid-cols-1');
    expect(classes.some(c => c.startsWith('grid-cols-['))).toBe(false);
  });

  it('keeps the two-pane grid on wide screens', () => {
    expect(cockpitGridClass(false)).toContain('grid-cols-[minmax(30rem,1.1fr)_minmax(25rem,.9fr)]');
  });
});
