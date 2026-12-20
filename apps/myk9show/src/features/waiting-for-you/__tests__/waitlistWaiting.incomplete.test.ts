import { describe, expect, it } from 'vitest';

import { summarizeWaitlistWaiting } from '../waitlistWaiting';

const base = {
  runOut: { count: 0, rows: [] },
  classNameById: new Map<string, string>(),
  spotsWaitForAPerson: false,
  settingRead: true,
};

describe('summarizeWaitlistWaiting incomplete (MYK9-3254)', () => {
  it('is complete when the setting and the read are current', () => {
    expect(summarizeWaitlistWaiting({ ...base, readCurrent: true }).incomplete).toBe(false);
  });

  it('is incomplete after a failed re-read that kept an old answer', () => {
    expect(summarizeWaitlistWaiting({ ...base, readCurrent: false }).incomplete).toBe(true);
  });

  it('is incomplete when the offering setting is not current', () => {
    expect(
      summarizeWaitlistWaiting({ ...base, settingRead: false, readCurrent: true }).incomplete
    ).toBe(true);
  });

  it('is incomplete when a person offers spots and the judge-day figures are unknown', () => {
    expect(
      summarizeWaitlistWaiting({
        ...base,
        spotsWaitForAPerson: true,
        spots: null,
        readCurrent: true,
      }).incomplete
    ).toBe(true);
  });
});
