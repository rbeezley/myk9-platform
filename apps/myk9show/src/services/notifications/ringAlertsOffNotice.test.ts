import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearRingAlertsOff,
  markRingAlertsTold,
  noteRingAlertsEnded,
  noteRingAlertsSignOut,
  readRingAlertsOff,
} from './ringAlertsOffNotice';

describe('ringAlertsOffNotice (MYK9-3817)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('records a sign-out to be told, which the later release does not overwrite', () => {
    noteRingAlertsSignOut();
    noteRingAlertsEnded();
    expect(readRingAlertsOff()).toBe('tell');
  });

  it('says nothing twice when the warning already said it', () => {
    markRingAlertsTold();
    noteRingAlertsSignOut();
    noteRingAlertsEnded();
    expect(readRingAlertsOff()).toBe('told');
  });

  it('records an expired sign-in until someone signs in', () => {
    noteRingAlertsEnded();
    expect(readRingAlertsOff()).toBe('ended');
    clearRingAlertsOff();
    expect(readRingAlertsOff()).toBeNull();
  });
});
