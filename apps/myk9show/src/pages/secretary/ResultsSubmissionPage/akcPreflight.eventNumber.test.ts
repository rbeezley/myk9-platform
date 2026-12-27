import { describe, expect, it } from 'vitest';
import type { AKCSubmissionData } from '@myk9/secretary';
import { checkAKCSubmission } from './akcPreflight';
import { buildAKCSubmissionReadiness } from './helpers';

const trial = (id: string, eventNumber: string | null) => ({
  id,
  name: 'Saturday AM',
  trialNumber: 1,
  date: '2026-10-10',
  judgeName: '',
  organization: 'AKC' as const,
  sportType: 'scent_work' as const,
  eventNumber,
});

const data = (trials: AKCSubmissionData['trials']): AKCSubmissionData => ({
  show: {
    id: 's',
    name: 'Show',
    clubName: 'Club',
    date: '2026-10-10',
    clubLicenseNumber: null,
    secretaryName: null,
    secretaryEmail: null,
  },
  trials,
  entries: [],
});

describe('AKC results with a blank event number (MYK9-3658)', () => {
  it('leaves a trial with no number and no results out of the file', () => {
    const { xml, eventNumberProblem } = checkAKCSubmission(
      data([trial('a', '2026000101'), trial('b', null)])
    );

    expect(xml).toContain('akceventid="2026000101"');
    expect(xml).not.toContain('akceventid=""');
    expect(eventNumberProblem).toBeNull();
  });

  it('names a trial with results and no number, and blocks sending', () => {
    const entry = {
      trialId: 'b',
      classId: 'c',
      dogName: 'Ziva',
      breed: 'Beagle',
      handlerName: 'Pat',
      className: 'Container Novice A',
      element: 'Container',
      level: 'Novice',
      section: 'A',
      registrationNumber: 'SR123',
      armbandNumber: 101,
      resultStatus: 'qualified',
    } as unknown as AKCSubmissionData['entries'][number];
    const result = checkAKCSubmission({ ...data([trial('b', null)]), entries: [entry] });

    expect(result.blockedMessage).toBe(
      'Add the AKC event number for Saturday AM on 10/10/2026 before sending results.'
    );
    expect(
      buildAKCSubmissionReadiness({
        entryCount: 1,
        missingRegistrationNumberCount: 0,
        eventNumberProblem: result.eventNumberProblem,
      }).canSend
    ).toBe(false);
  });

  it('blocks two trials that share an event number', () => {
    const result = checkAKCSubmission(
      data([trial('a', '2026000101'), { ...trial('b', '2026000101 '), name: 'Saturday PM' }])
    );

    expect(result.eventNumberProblem).toBe(
      'Give Saturday AM on 10/10/2026, Saturday PM on 10/10/2026 different AKC event numbers'
    );
  });
});
