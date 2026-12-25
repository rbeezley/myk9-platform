import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { isScentWork, STYLE_PICKER_ORDER, styleImage } from '../catalog';
import { lastPublishedStyle } from '../useLastPublishedStyle';

const show = (clubId: string, style: string | null, publishedAt: string | null): Show =>
  ({
    name: `${clubId} ${style}`,
    clubId,
    experiencePublishedStyle: style,
    experiencePublishedAt: publishedAt,
  }) as Show;

describe('premium style catalog', () => {
  it('has a picture of every style', async () => {
    const files = Object.keys(import.meta.glob('../../../../../public/style-previews/*.webp'));
    for (const style of STYLE_PICKER_ORDER) {
      for (const kind of ['thumb', 'page', 'premium'] as const) {
        expect(files.some(file => file.endsWith(styleImage(style, kind)))).toBe(true);
      }
    }
  });

  it('counts scent work and nosework trials', () => {
    expect(isScentWork(['Scent Work'])).toBe(true);
    expect(isScentWork(['Nosework'])).toBe(true);
    expect(isScentWork(['ASCA Scent Detection'])).toBe(true);
    expect(isScentWork(['Rally', undefined])).toBe(false);
  });

  it('copies the club’s most recently published show', () => {
    const shows = [
      show('a', 'poster', '2026-01-01T00:00:00Z'),
      show('a', 'heritage', '2026-06-01T00:00:00Z'),
      show('b', 'banner', '2026-09-01T00:00:00Z'),
      show('a', null, null),
    ];
    expect(lastPublishedStyle(shows, 'a')).toBe('heritage');
    expect(lastPublishedStyle(shows, 'c')).toBeNull();
  });
});
