import { describe, expect, it } from 'vitest';
import type { ReportProps } from '@/lib/reports/types';
import {
  buildOfficialPdfFilename,
  getOfficialPdfMissingFieldLabels,
  getOfficialPdfReportConfig,
  isStaticOfficialPdfReport,
} from '../officialPdfReports';

const reportProps = {
  allClasses: [
    {
      element: 'Container',
      id: 'class-1',
      judgeName: 'Pat Judge',
      level: 'Novice',
      trialId: 'trial-1',
    },
  ],
  clubName: 'Demo Scent Work Club',
  entries: [],
  organization: 'AKC',
  showName: 'Demo Trial',
  sortOrder: '',
  trial: {
    date: '2026-06-12',
    judgeName: 'Pat Judge',
    registryId: 'AKC',
    trialNumber: '2026/1234 A',
  },
} satisfies ReportProps;

describe('getOfficialPdfReportConfig', () => {
  it('uses the AKC Trial Secretary PDF for AKC trial secretary reports', () => {
    const config = getOfficialPdfReportConfig('trial-secretary-report', reportProps);

    expect(config?.templateId).toBe('akc-scent-work-trial-secretary-report');
    expect(config?.actionLabel).toBe('Download AKC Trial Secretary PDF');
  });

  it('uses the UKC Nosework PDF for UKC trial secretary reports', () => {
    const config = getOfficialPdfReportConfig('trial-secretary-report', {
      ...reportProps,
      organization: 'AKC',
      trial: { ...reportProps.trial, registryId: 'UKC' },
    });

    expect(config?.templateId).toBe('ukc-nosework-trial-report');
    expect(config?.actionLabel).toBe('Download UKC Trial Report PDF');
  });

  it('maps the catalog UKC report id to the UKC Nosework PDF', () => {
    const config = getOfficialPdfReportConfig('ukc-nosework-trial-report', {
      ...reportProps,
      trial: { ...reportProps.trial, registryId: 'UKC' },
    });

    expect(config?.templateId).toBe('ukc-nosework-trial-report');
    expect(config?.actionLabel).toBe('Download UKC Trial Report PDF');
  });

  it.each([null, undefined, '', '   '])(
    'reads a %j trial registry as AKC (the helper default)',
    registryId => {
      const props = {
        ...reportProps,
        trial: { ...reportProps.trial, registryId },
      } as unknown as ReportProps;

      expect(getOfficialPdfReportConfig('trial-secretary-report', props)?.templateId).toBe(
        'akc-scent-work-trial-secretary-report'
      );
      expect(getOfficialPdfReportConfig('ukc-nosework-trial-report', props)).toBeNull();
    }
  );

  it('does not dispatch the dedicated UKC report for a non-UKC trial', () => {
    expect(getOfficialPdfReportConfig('ukc-nosework-trial-report', reportProps)).toBeNull();
  });

  it('uses the trial registry instead of the show organization label', () => {
    const config = getOfficialPdfReportConfig('trial-secretary-report', {
      ...reportProps,
      organization: 'UKC (United Kennel Club)',
    });

    expect(config?.templateId).toBe('akc-scent-work-trial-secretary-report');
  });

  it('maps AKC judge and chairman report ids to their official PDFs', () => {
    expect(getOfficialPdfReportConfig('akc-judge-report', reportProps)?.templateId).toBe(
      'akc-scent-work-judge-report'
    );
    expect(getOfficialPdfReportConfig('trial-chairman-report', reportProps)?.templateId).toBe(
      'akc-scent-work-trial-chairman-report'
    );
  });

  it('draws the UKC judge’s books and score sheet onto their templates (MYK9-3829)', () => {
    const drawnReports = [
      'ukc-nosework-judges-book-element',
      'ukc-nosework-judges-book-handler-discrimination',
      'ukc-nosework-trial-score-sheet',
    ] as const;

    for (const reportId of drawnReports) {
      const config = getOfficialPdfReportConfig(reportId, reportProps);

      expect(config?.templateId).toBe(reportId);
      expect(config?.draw).toBeTypeOf('function');
    }
  });

  it('maps ASCA packet report ids to their official PDFs', () => {
    const staticReports = [
      'asca-scent-detection-entry-form',
      'asca-scent-detection-score-sheet',
    ] as const;

    for (const reportId of staticReports) {
      const config = getOfficialPdfReportConfig(reportId, {
        ...reportProps,
        organization: 'ASCA',
        trial: { ...reportProps.trial, registryId: 'ASCA' },
      });

      expect(config?.templateId).toBe(reportId);
      expect(config?.downloadMode).toBe('static');
    }

    // MYK9-3683: no fillable fields, so these are drawn onto the official page.
    for (const reportId of [
      'asca-scent-detection-trial-report',
      'asca-scent-detection-trial-roster',
    ] as const) {
      const config = getOfficialPdfReportConfig(reportId, reportProps);
      expect(config?.templateId).toBe(reportId);
      expect(config?.draw).toBeTypeOf('function');
      expect(isStaticOfficialPdfReport(reportId)).toBe(false);
    }

    expect(
      getOfficialPdfReportConfig('asca-scent-detection-gross-receipts', reportProps)?.templateId
    ).toBe('asca-scent-detection-gross-receipts');
    expect(
      getOfficialPdfReportConfig('asca-scent-detection-post-event-evaluation', reportProps)
        ?.templateId
    ).toBe('asca-scent-detection-post-event-evaluation');
  });

  it('returns null for reports without official PDFs', () => {
    expect(getOfficialPdfReportConfig('check-in-sheet', reportProps)).toBeNull();
  });
});

describe('buildOfficialPdfFilename', () => {
  it('numbers the parts of an event-wide form split across files', () => {
    const config = getOfficialPdfReportConfig('asca-scent-detection-gross-receipts', null)!;

    expect(buildOfficialPdfFilename(config, { ...reportProps, trial: undefined }, 2)).toBe(
      'asca-scent-detection-gross-receipts-event-part-2.pdf'
    );
  });

  it('sanitizes trial numbers for official filenames', () => {
    const config = getOfficialPdfReportConfig('trial-secretary-report', reportProps);

    expect(config ? buildOfficialPdfFilename(config, reportProps) : '').toBe(
      'akc-trial-secretary-report-2026-1234-A.pdf'
    );
  });

  it('falls back to trial when the trial number is missing', () => {
    const config = getOfficialPdfReportConfig('trial-chairman-report', reportProps);

    expect(
      config
        ? buildOfficialPdfFilename(config, {
            ...reportProps,
            trial: { ...reportProps.trial, trialNumber: '' },
          })
        : ''
    ).toBe('akc-trial-chairman-report-trial.pdf');
  });
});

describe('isStaticOfficialPdfReport', () => {
  it('is true for the templates with no AcroForm fields at all (MYK9-828)', () => {
    expect(isStaticOfficialPdfReport('asca-scent-detection-entry-form')).toBe(true);
    expect(isStaticOfficialPdfReport('asca-scent-detection-score-sheet')).toBe(true);
    expect(isStaticOfficialPdfReport('ukc-nosework-judges-book-element')).toBe(false);
  });

  it('is false for a report that actually fills its fields', () => {
    expect(isStaticOfficialPdfReport('ukc-nosework-trial-report')).toBe(false);
    expect(isStaticOfficialPdfReport('trial-secretary-report')).toBe(false);
  });

  it('is false for an unknown report id', () => {
    expect(isStaticOfficialPdfReport('not-a-real-report')).toBe(false);
  });
});

describe('getOfficialPdfMissingFieldLabels', () => {
  it('reuses the generic missing-field warning contract', () => {
    const numbered = { ...reportProps, trial: { ...reportProps.trial, eventNumber: '2026/1234' } };
    expect(getOfficialPdfMissingFieldLabels('akc-judge-report', numbered)).toEqual([
      'Location',
      'Judge Email',
    ]);
    expect(getOfficialPdfMissingFieldLabels('check-in-sheet', reportProps)).toEqual([]);
  });
});

describe('getOfficialPdfMissingFieldLabels officials (MYK9-1386)', () => {
  const person = {
    name: 'Pat Person',
    streetAddress: null,
    city: null,
    state: null,
    zipCode: null,
    phone: null,
    email: null,
  };
  const withOfficials = { ...reportProps, officials: { chairperson: person, secretary: person } };
  const withoutOfficials = { ...reportProps, officials: null };

  it.each([
    ['trial-chairman-report', 'Trial Chair'],
    ['trial-secretary-report', 'Trial Secretary'],
  ])('%s no longer asks for %s when show_officials names one', (reportId, label) => {
    expect(getOfficialPdfMissingFieldLabels(reportId, withOfficials)).not.toContain(label);
  });

  it.each([
    ['trial-chairman-report', 'Trial Chair'],
    ['trial-secretary-report', 'Trial Secretary'],
  ])('%s still asks for %s when no official is read (negative control)', (reportId, label) => {
    expect(getOfficialPdfMissingFieldLabels(reportId, withoutOfficials)).toContain(label);
  });
});
