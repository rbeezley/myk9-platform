import { describe, expect, it } from 'vitest';
import { deriveResultReleaseDisplay } from './resultReleaseDisplay';

const POSTED = '2026-10-24T15:00:00Z';
const INITIALLED = '2026-10-24T18:00:00Z';

describe('deriveResultReleaseDisplay (MYK9-263 / MYK9-805 / MYK9-2709)', () => {
  it('withholds the placement and marks preliminary before posting', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: null,
      judgeSignedOffAt: null,
      resultStatus: 'qualified',
      finalPlacement: 1,
    });

    expect(display).toEqual({ isReleased: false, placement: undefined, isPreliminary: true });
  });

  // MYK9-2709: a posted result is preliminary until the judge initials.
  it('shows the placement once posted, still preliminary until the judge initials', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: POSTED,
      judgeSignedOffAt: null,
      resultStatus: 'qualified',
      finalPlacement: 1,
    });

    expect(display).toEqual({ isReleased: true, placement: 1, isPreliminary: true });
  });

  it('drops "preliminary" once posted and initialled', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: POSTED,
      judgeSignedOffAt: INITIALLED,
      resultStatus: 'qualified',
      finalPlacement: 1,
    });

    expect(display).toEqual({ isReleased: true, placement: 1, isPreliminary: false });
  });

  // Initials recorded on a class that was then hidden: hidden is hidden, and still preliminary.
  it('stays unposted and preliminary when initialled but not posted', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: null,
      judgeSignedOffAt: INITIALLED,
      resultStatus: 'qualified',
      finalPlacement: 1,
    });

    expect(display).toEqual({ isReleased: false, placement: undefined, isPreliminary: true });
  });

  it('never shows a placement for a non-qualifying result, even once posted', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: POSTED,
      judgeSignedOffAt: INITIALLED,
      resultStatus: 'nq',
      finalPlacement: 2,
    });

    expect(display.placement).toBeUndefined();
  });

  // 0 is the un-ranked DB default, not a placement.
  it('never shows the un-ranked 0 default as a placement', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: POSTED,
      judgeSignedOffAt: INITIALLED,
      resultStatus: 'qualified',
      finalPlacement: 0,
    });

    expect(display.placement).toBeUndefined();
  });

  it('says preliminary with no placement to withhold when there is none yet', () => {
    const display = deriveResultReleaseDisplay({
      resultsReleasedAt: null,
      judgeSignedOffAt: null,
      resultStatus: 'qualified',
      finalPlacement: null,
    });

    expect(display).toEqual({ isReleased: false, placement: undefined, isPreliminary: true });
  });
});
