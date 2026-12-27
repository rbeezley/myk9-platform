import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BANNED_COPY } from './landingCopy';
import { HERO_PHOTO_SIZES } from '../heroPhoto';
import { steps, stories, labels, notes } from '../heartland';
const appRoot = resolve(__dirname, '../../../../..');
const publicDir = resolve(appRoot, 'public');
describe('Heartland trial tour', () => {
  it('keeps landing text at or above 14px', () => {
    for (const file of ['heartland', 'responsive', 'sections', 'screens', 'tour', 'gallery']) {
      const css = readFileSync(resolve(__dirname, '..', file + '.css'), 'utf8');
      for (const size of css.matchAll(/font-size:\s*(?:clamp\()?([\d.]+)px/g)) {
        expect(Number(size[1]), file + ': ' + size[0]).toBeGreaterThanOrEqual(14);
      }
    }
  });
  it('checks copy in every chapter and gallery, including hidden slides', () => {
    const copy = [
      ...Object.values(labels),
      ...Object.values(notes),
      ...steps.flatMap(({ name, time, title, accent, description }) => [
        name,
        time,
        title,
        accent,
        description,
      ]),
    ];
    for (const line of copy) for (const rule of BANNED_COPY) expect(line).not.toMatch(rule);
  });
  it('opens each preview at its own position and includes all 34 captures', () => {
    expect(steps).toHaveLength(7);
    for (const step of steps) expect(step.slides).toContain(step.preview);
    const slides = new Set([...stories.flat(), ...steps.flatMap(step => step.slides)]);
    expect(slides.size).toBe(34);
    for (const key of slides) {
      expect(labels[key]).toBeTruthy();
      expect(notes[key]).toBeTruthy();
      expect(existsSync(resolve(publicDir, 'landing/heartland/views', key + '.webp')), key).toBe(
        true
      );
    }
  });
  it('ships a real share image and light hero variants', () => {
    for (const [name, maxKb] of [
      ['og-image.jpg', 250],
      ['landing/heartland/pair.webp', 250],
      ['landing/heartland/pair-sm.webp', 120],
    ] as const) {
      const file = resolve(publicDir, name);
      expect(existsSync(file), name).toBe(true);
      expect(statSync(file).size, name).toBeLessThanOrEqual(maxKb * 1024);
      const bytes = readFileSync(file);
      if (name.endsWith('.jpg')) expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff');
      else expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
    }
  });

  // A preload whose sizes differ from the <img> makes the browser fetch the hero twice.
  it('preloads the hero with the same sizes the hero image uses', () => {
    const doc = new DOMParser().parseFromString(
      readFileSync(resolve(appRoot, 'index.html'), 'utf8'),
      'text/html'
    );
    const preload = doc.querySelector(
      'link[rel="preload"][as="image"][imagesrcset*="heartland/pair"]'
    );
    expect(preload, 'hero preload').not.toBeNull();
    expect(preload!.getAttribute('imagesizes')).toBe(HERO_PHOTO_SIZES);
  });

  it('keeps landing screenshots out of the service-worker precache', () => {
    const config = readFileSync(resolve(appRoot, 'vite.config.ts'), 'utf8');
    expect(config).toMatch(/globIgnores:\s*\[[^\]]*'landing\/\*\*'/);
  });
});
