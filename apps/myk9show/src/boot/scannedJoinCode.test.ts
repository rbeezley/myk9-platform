import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearHandedOffPasscode, readHandedOffPasscode } from '../pages/passcodeHandoff';
import { captureScannedJoinCode, watchForScannedJoinCode } from './scannedJoinCode';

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

  it('takes a second scan in an open tab and loads the page again', () => {
    const reload = vi.fn();
    const later = vi.fn();
    const stop = watchForScannedJoinCode(window, reload);
    window.addEventListener('popstate', later);

    go('/at-show#code=q2w3e');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(readHandedOffPasscode()).toBe('q2w3e');
    expect(window.location.hash).toBe('');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledTimes(1);
    window.removeEventListener('popstate', later);
    stop();
  });

  it('runs in start.ts before the file that starts Sentry is loaded', () => {
    const source = readFileSync(resolve(__dirname, '../start.ts'), 'utf8');
    const capture = source.indexOf('captureScannedJoinCode();');
    expect(capture).toBeGreaterThan(-1);
    expect(source).toContain('watchForScannedJoinCode();');
    expect(capture).toBeLessThan(source.indexOf("import('./main')"));
  });
});
