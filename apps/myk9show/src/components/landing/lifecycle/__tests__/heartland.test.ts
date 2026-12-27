import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { steps, stories, labels, notes } from '../heartland';
describe('Heartland trial tour', () => {
  it('opens each preview at its own position and includes all 34 captures', () => {
    expect(steps).toHaveLength(7);
    for (const step of steps) expect(step.slides).toContain(step.preview);
    const slides = new Set([...stories.flat(), ...steps.flatMap(step => step.slides)]);
    expect(slides.size).toBe(34);
    for (const key of slides) {
      expect(labels[key]).toBeTruthy();
      expect(notes[key]).toBeTruthy();
      expect(existsSync(resolve('public/landing/heartland/views', key + '.webp')), key).toBe(true);
    }
  });
});
