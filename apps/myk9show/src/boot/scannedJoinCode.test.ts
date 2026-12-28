import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHandedOffPasscode, readHandedOffPasscode } from '../pages/passcodeHandoff';
import { captureScannedJoinCode } from './scannedJoinCode';

const go = (url: string) => window.history.replaceState(null, '', url);

describe('captureScannedJoinCode (MYK9-3705)', () => {
  beforeEach(() => {
    clearHandedOffPasscode();
    go('/');
  });

  it('keeps the scanned code and takes it out of the address bar', () => {
    go('/at-show?x=1#code=j4x8p');
    captureScannedJoinCode();
    expect(readHandedOffPasscode()).toBe('j4x8p');
    expect(window.location.href).not.toContain('j4x8p');
    expect(window.location.pathname + window.location.search).toBe('/at-show?x=1');
  });

  it('strips a malformed code without keeping it', () => {
    go('/at-show#code=%3Cscript%3E');
    captureScannedJoinCode();
    expect(window.location.hash).toBe('');
    expect(readHandedOffPasscode()).toBeNull();
  });

  it('leaves other pages and other fragments alone', () => {
    go('/shows#code=j4x8p');
    captureScannedJoinCode();
    expect(window.location.hash).toBe('#code=j4x8p');
    go('/at-show#access_token=abc');
    captureScannedJoinCode();
    expect(window.location.hash).toBe('#access_token=abc');
    expect(readHandedOffPasscode()).toBeNull();
  });

  it('runs in start.ts before the file that starts Sentry is loaded', () => {
    const source = readFileSync(resolve(__dirname, '../start.ts'), 'utf8');
    const capture = source.indexOf('captureScannedJoinCode();');
    expect(capture).toBeGreaterThan(-1);
    expect(capture).toBeLessThan(source.indexOf("import('./main')"));
  });
});
