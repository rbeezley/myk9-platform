import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import type { ShowMapClassInput } from '../showMapTypes';
import {
  buildClassProgress,
  classifyClassWrapUpStatus,
  classifyEntryCheckInStatus,
  classifyEntryRunStatus,
} from '../showMapStatus';

const makeClass = (status: string): ShowMapClassInput => fromPartial({ status });
// MYK9-1030: the judge's sign-off is recorded on the class, for the judge's whole day.
const makeSignedClass = (status: string): ShowMapClassInput =>
  fromPartial({ status, judgeSignedOffAt: '2026-05-18T20:00:00Z' });

describe('showMapStatus', () => {
  describe('classifyClassWrapUpStatus', () => {
    it('hides wrap-up status until the class is complete', () => {
      expect(classifyClassWrapUpStatus(makeClass('In Progress'), [])).toBeUndefined();
    });

    it('does not ask for a judge signature on a running class whose only rows moved out (MYK9-1072)', () => {
      expect(
        classifyClassWrapUpStatus(makeClass('In Progress'), [
          { entry_status: 'moved' },
          { entry_status: 'moved' },
        ])
      ).toBeUndefined();
    });

    it.each(['moved', 'not_accepted'])(
      'a completed class whose only entry is %s owes no judge sign-off (MYK9-2705)',
      entryStatus => {
        expect(
          classifyClassWrapUpStatus(makeClass('Completed'), [{ entry_status: entryStatus }])
        ).toMatchObject({ value: 'class-ready-for-wrap-up' });
      }
    );

    it('a completed class whose only entry is absent still owes the judge sign-off (MYK9-2705)', () => {
      expect(
        classifyClassWrapUpStatus(makeClass('Completed'), [{ entry_status: 'absent' }])
      ).toMatchObject({ value: 'needs-judge-signature' });
    });

    it('marks completed classes without closeout metadata as ready for wrap-up', () => {
      expect(classifyClassWrapUpStatus(makeClass('Complete'), [])).toMatchObject({
        value: 'class-ready-for-wrap-up',
        label: 'Ready for wrap-up',
        kind: 'neutral',
      });
    });

    it('marks completed classes with unsigned entries as attention', () => {
      expect(
        classifyClassWrapUpStatus(makeClass('Complete'), [{ judge_signature_timestamp: null }])
      ).toMatchObject({
        value: 'needs-judge-signature',
        label: "Needs judge's initials",
        kind: 'attention',
      });
    });

    it('marks signed completed classes before submission', () => {
      expect(
        classifyClassWrapUpStatus(makeSignedClass('Complete'), [{ is_scored: true }])
      ).toMatchObject({
        value: 'signed-by-judge',
        label: 'Initialed by judge',
        kind: 'neutral',
      });
    });

    it('marks submitted completed classes as complete', () => {
      expect(
        classifyClassWrapUpStatus(makeClass('Complete'), [], {
          resultSubmittedAt: '2026-05-18',
        })
      ).toMatchObject({
        value: 'submitted-to-registry',
        label: 'Submitted to registry',
        kind: 'complete',
      });
    });

    it('uses completed entry progress as the completion fallback', () => {
      expect(
        classifyClassWrapUpStatus(makeSignedClass('Scheduled'), [{ is_scored: true }])
      ).toMatchObject({
        value: 'signed-by-judge',
        label: 'Initialed by judge',
        kind: 'neutral',
      });
    });

    it('counts pulled entries as accounted for without requiring judge signatures', () => {
      const entries = [
        { is_scored: true },
        { entry_status: 'scratched', check_in_status: 'pulled' },
      ];

      expect(buildClassProgress(makeClass('In Progress'), entries)).toMatchObject({
        completed: 2,
        total: 2,
        label: '2/2 entries complete',
      });
      expect(classifyClassWrapUpStatus(makeSignedClass('In Progress'), entries)).toMatchObject({
        value: 'signed-by-judge',
        label: 'Initialed by judge',
        kind: 'neutral',
      });
    });

    it('skips signature requirement when all entries are scratched', () => {
      expect(
        classifyClassWrapUpStatus(makeClass('In Progress'), [
          { entry_status: 'scratched', check_in_status: 'pulled' },
        ])
      ).toMatchObject({
        value: 'class-ready-for-wrap-up',
        label: 'Ready for wrap-up',
        kind: 'neutral',
      });
    });
  });

  it('keeps check-in and run status independent', () => {
    const entry = {
      id: 'entry-1',
      entry_status: 'accepted',
      check_in_status: 'checked-in',
    };

    expect(classifyEntryRunStatus(entry)?.label).toBe('Pending');
    expect(classifyEntryCheckInStatus(entry)?.label).toBe('Checked in');
  });

  it('no longer routes check-in conflict through the secretary run-status classifier (myK9Q owns that signal)', () => {
    const entry = {
      id: 'entry-1',
      entry_status: 'accepted',
      check_in_status: 'conflict',
      is_scored: true,
    };

    // Conflict is now informational only — scored completion wins in the
    // secretary's view since the gate steward (myK9Q) owns conflict response.
    expect(classifyEntryRunStatus(entry)?.label).toBe('Complete');
  });

  it.each([
    [
      'scored completion beats check-in conflict',
      { entry_status: 'accepted', check_in_status: 'conflict', is_scored: true },
      'Complete',
    ],
    [
      'scratch beats scored completion',
      { entry_status: 'scratch', check_in_status: 'completed', is_scored: true },
      'Pulled',
    ],
    [
      'completed beats in-ring timing',
      { entry_status: 'accepted', check_in_status: 'in-ring', is_scored: true },
      'Complete',
    ],
    [
      // MYK9-825: the retired source record of a move-up. It still carries
      // its old class_id, so it must read as something a secretary can tell
      // apart from an ordinary pending entry — not fall through unclassified.
      "'moved' (a move-up's retired source record) reads as Moved, not Pending",
      { entry_status: 'moved' },
      'Moved',
    ],
  ])('applies precedence: %s', (_name, entry, expectedLabel) => {
    expect(classifyEntryRunStatus(entry)?.label).toBe(expectedLabel);
  });

  describe('in-ring uses the shared Ringside rule (MYK9-1892)', () => {
    it('a leftover ring_entry_time on a checked-in, not-in-ring dog is not In ring', () => {
      const status = classifyEntryRunStatus({
        entry_status: 'accepted',
        check_in_status: 'checked-in',
        is_in_ring: false,
        ring_entry_time: '2026-09-18T12:00:00Z',
      });
      expect(status?.value).not.toBe('in-ring');
      expect(status?.label).toBe('Pending');
    });

    it.each([
      ['check-in in-ring', { check_in_status: 'in-ring' }],
      ['is_in_ring flag', { check_in_status: 'checked-in', is_in_ring: true }],
    ])('a genuine in-ring dog (%s) is still In ring', (_name, fields) => {
      expect(
        classifyEntryRunStatus({
          entry_status: 'accepted',
          ring_entry_time: '2026-09-18T12:00:00Z',
          ...fields,
        })?.label
      ).toBe('In ring');
    });

    it('a stale in-ring flag on a withdrawn row is not In ring', () => {
      expect(classifyEntryRunStatus({ entry_status: 'withdrawn', is_in_ring: true })?.label).toBe(
        'Pulled'
      );
    });
  });

  it("classifies 'moved' as muted, matching pulled/scratched (MYK9-825)", () => {
    expect(classifyEntryRunStatus({ entry_status: 'moved' })).toEqual({
      value: 'moved',
      label: 'Moved',
      kind: 'muted',
    });
  });

  it('maps backed check-in gate states', () => {
    expect(classifyEntryCheckInStatus({ check_in_status: 'come-to-gate' })?.label).toBe(
      'Called to gate'
    );
    expect(classifyEntryCheckInStatus({ check_in_status: 'at-gate' })?.label).toBe('At gate');
    expect(classifyEntryCheckInStatus({ check_in_status: 'pulled' })?.label).toBe('Pulled');
  });

  it('hides unknown statuses instead of guessing', () => {
    expect(classifyEntryCheckInStatus({ check_in_status: 'mystery' })).toBeUndefined();
    expect(classifyEntryRunStatus({ entry_status: 'mystery' })).toBeUndefined();
  });
});
