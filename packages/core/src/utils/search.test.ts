import { describe, it, expect } from 'vitest';
import { matchesSearch, matchesAny } from './search';

describe('matchesSearch', () => {
  it('should match case-insensitively', () => {
    expect(matchesSearch('Hello World', 'hello')).toBe(true);
  });

  it('should match uppercase search against lowercase text', () => {
    expect(matchesSearch('hello world', 'WORLD')).toBe(true);
  });

  it('should return false when no match', () => {
    expect(matchesSearch('Hello World', 'foo')).toBe(false);
  });

  it('should return true for empty search term', () => {
    expect(matchesSearch('Hello World', '')).toBe(true);
  });

  it('should return false for null text', () => {
    expect(matchesSearch(null, 'test')).toBe(false);
  });

  it('should return false for undefined text', () => {
    expect(matchesSearch(undefined, 'test')).toBe(false);
  });

  it('should return true for null text with empty search', () => {
    expect(matchesSearch(null, '')).toBe(false);
  });

  it('should match partial strings', () => {
    expect(matchesSearch('Golden Retriever', 'ret')).toBe(true);
  });
});

describe('matchesAny', () => {
  it('should return true if any value matches', () => {
    expect(matchesAny(['John', 'Doe', 'john@example.com'], 'john')).toBe(true);
  });

  it('should return false if no values match', () => {
    expect(matchesAny(['Hello', 'World'], 'foo')).toBe(false);
  });

  it('should return true for empty search term', () => {
    expect(matchesAny(['Hello', 'World'], '')).toBe(true);
  });

  it('should handle null values in the array', () => {
    expect(matchesAny([null, 'Hello', undefined], 'hello')).toBe(true);
  });

  it('should return false when all values are null/undefined', () => {
    expect(matchesAny([null, undefined], 'test')).toBe(false);
  });

  it('should match case-insensitively', () => {
    expect(matchesAny(['UPPERCASE', 'lowercase'], 'Upper')).toBe(true);
  });

  it('should handle empty array with non-empty search', () => {
    expect(matchesAny([], 'test')).toBe(false);
  });

  it('should handle empty array with empty search', () => {
    expect(matchesAny([], '')).toBe(true);
  });
});
