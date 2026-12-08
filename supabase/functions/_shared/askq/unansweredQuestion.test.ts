// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildUnansweredQuestionRow, normalizeAskQRoute } from './unansweredQuestion.ts';

describe('normalizeAskQRoute', () => {
  it('keeps the path and replaces uuid and numeric segments, dropping query and hash', () => {
    expect(
      normalizeAskQRoute('/shows/0b6d2f0e-1111-4222-8333-444455556666/entries/12?tab=x#top')
    ).toBe('/shows/:id/entries/:id');
  });

  it('rejects anything that is not a path', () => {
    expect(normalizeAskQRoute('https://evil.example/x')).toBeNull();
    expect(normalizeAskQRoute(42)).toBeNull();
    expect(normalizeAskQRoute(undefined)).toBeNull();
  });

  it('caps the length', () => {
    expect(normalizeAskQRoute(`/${'a'.repeat(400)}`)?.length).toBe(120);
  });
});

describe('buildUnansweredQuestionRow', () => {
  it('holds the question text and route and nothing else', () => {
    expect(buildUnansweredQuestionRow('  How do I x?  ', '/home')).toEqual({
      question: 'How do I x?',
      route: '/home',
    });
  });
});
