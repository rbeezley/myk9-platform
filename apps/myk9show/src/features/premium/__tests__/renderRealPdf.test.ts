import { describe, expect, it } from 'vitest';
import { stripFsPrefix } from './fixtures/renderRealPdf';

describe('stripFsPrefix', () => {
  it('keeps the leading slash on POSIX paths', () => {
    expect(stripFsPrefix('/@fs/Users/me/font.ttf')).toBe('/Users/me/font.ttf');
  });

  it('drops the slash before a Windows drive letter', () => {
    expect(stripFsPrefix('/@fs/C:/AI-Projects/font.ttf')).toBe('C:/AI-Projects/font.ttf');
  });

  it('leaves a path with no /@fs prefix alone', () => {
    expect(stripFsPrefix('/fonts/font.ttf')).toBe('/fonts/font.ttf');
  });
});
