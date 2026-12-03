/**
 * Regression tests for the impeccable p5 blockers.
 *
 * These two pages decide whether a secretary files results with a sanctioning
 * organisation. Every finding below is the same defect the sweep keeps meeting
 * -- an unread value rendered as a settled fact -- but here the fact is
 * "results are submitted" or "these are safe to send", so the consequence
 * leaves the software: a duplicate filing with AKC, or a show closed out
 * believing results went in when they did not.
 */

import { describe, it, expect } from 'vitest';
import { chooseDefaultSubmissionOptionKey } from '../ResultsSubmissionPage/submissionOptions';
import type { RegistrySubmissionOption } from '../ResultsSubmissionPage/submissionOptions';

const OPTIONS = [
  { key: 'AKC:scent_work', organization: 'AKC', label: 'AKC Scent Work' },
  { key: 'UKC:nosework', organization: 'UKC', label: 'UKC Nosework' },
  { key: 'ASCA:scent_detection', organization: 'ASCA', label: 'ASCA Scent Detection' },
] as unknown as RegistrySubmissionOption[];

describe('chooseDefaultSubmissionOptionKey — an unknown registry is not AKC (audit A5)', () => {
  it('selects nothing when the show record has not loaded', () => {
    // The show query has no networkMode, so offline it pauses and `show` is
    // null. `?? ''` used to fall through to 'AKC', making an unloaded show
    // indistinguishable from a genuine AKC one -- on a UKC trial that
    // preselected AKC Scent Work and printed AKC closeout steps.
    expect(chooseDefaultSubmissionOptionKey(undefined, OPTIONS)).toBe('');
    expect(chooseDefaultSubmissionOptionKey(null, OPTIONS)).toBe('');
    expect(chooseDefaultSubmissionOptionKey('', OPTIONS)).toBe('');
    expect(chooseDefaultSubmissionOptionKey('   ', OPTIONS)).toBe('');
  });

  it('selects nothing for an organization it does not recognise', () => {
    // Guessing AKC for an unrecognised registry is the same error as guessing
    // it for an absent one.
    expect(chooseDefaultSubmissionOptionKey('CPE', OPTIONS)).toBe('');
  });

  it('still resolves each registry it does recognise', () => {
    expect(chooseDefaultSubmissionOptionKey('AKC', OPTIONS)).toBe('AKC:scent_work');
    expect(chooseDefaultSubmissionOptionKey('UKC', OPTIONS)).toBe('UKC:nosework');
    expect(chooseDefaultSubmissionOptionKey('ASCA', OPTIONS)).toBe('ASCA:scent_detection');
  });

  it('matches case-insensitively and inside a longer name', () => {
    expect(chooseDefaultSubmissionOptionKey('ukc nosework', OPTIONS)).toBe('UKC:nosework');
  });
});
