import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { REPORT_ENTRY_SOURCE } from '@/lib/reports/types';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import {
  buildUKCNoseworkTrialReportValues,
  countUKCNoseworkEntries,
} from '../ukcNoseworkTrialReport';
import { UKC_NOSEWORK_TRIAL_REPORT_FIELDS } from '../ukcNoseworkTrialReportFields';
import { fillPdfForm } from '../pdfForm';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');

const baseEntry = {
  armband: '101',
  breed: 'Beagle',
  callName: 'Rocket',
  checkInStatus: null,
  finalPlacement: null,
  handler: 'Jamie Walker',
  isScored: false,
  registrationNumber: null,
  resultText: null,
  runOrder: 1,
  searchTimeSeconds: null,
  section: null,
  totalFaults: null,
} satisfies Omit<ReportEntry, 'id'>;

function makeEntry(overrides: Partial<ReportEntry> = {}): ReportEntry {
  return {
    ...baseEntry,
    id: overrides.id ?? 'entry-1',
    ...overrides,
  };
}

const reportProps = {
  clubName: 'Demo Nosework Club',
  entries: [
    makeEntry({
      id: 'ukc-online-1',
      entrySource: REPORT_ENTRY_SOURCE.UKC_ONLINE,
      paymentMethod: 'online',
    }),
    makeEntry({ id: 'pre-1' }),
    makeEntry({ id: 'pre-2', isDayOfShow: false }),
    makeEntry({ id: 'day-1', isDayOfShow: true }),
    makeEntry({ id: 'day-2', isDayOfShow: true, paymentMethod: 'cash' }),
  ],
  showName: 'Demo UKC Trial',
  sortOrder: '',
  trial: {
    date: '2026-06-12',
    judgeName: 'Pat Judge',
    trialNumber: '2026123401',
    // TEXT columns holding an already-formatted display string (MYK9-828
    // review) — never an ISO timestamp; see docs/UKC-forms and
    // 073_trial_field_sync.sql.
    actualStartTime: '9:00 AM',
    actualEndTime: '3:30 PM',
    dayTrialNumber: 1,
  },
  ukcTrialReportContext: {
    venueCity: 'Springfield',
    venueState: 'IL',
    clubNumber: 'UKC-4821',
    chairperson: {
      name: 'Alex Chairperson',
      streetAddress: '1 Chair Way',
      city: 'Springfield',
      state: 'IL',
      zipCode: '62701',
      phone: '2175551000',
      email: 'chair@example.com',
    },
    secretary: {
      name: 'Sam Secretary',
      streetAddress: '2 Secretary Ave',
      city: 'Decatur',
      state: 'IL',
      zipCode: '62521',
      phone: '2175552000',
      email: 'secretary@example.com',
    },
  },
} satisfies ReportProps;

describe('countUKCNoseworkEntries', () => {
  it('counts a move-up once -- the superseded source is not a second run (MYK9-639)', () => {
    // The finding's own pair: one dog, one $35 pre-entry, moved up. The source
    // is left `moved` carrying the money it was paid with; the destination
    // carries the same money into the new class.
    const counts = countUKCNoseworkEntries([
      makeEntry({ id: 'source-moved', entryStatus: 'moved', paymentMethod: 'check' }),
      makeEntry({ id: 'destination', entryStatus: 'confirmed', paymentMethod: 'check' }),
    ]);

    expect(counts.totalEntries).toBe(1);
    expect(counts.preEntries).toBe(1);
    expect(counts.dayOfShowEntries).toBe(0);
    expect(counts.onlineEntries).toBe(0);
  });

  it('does not bill entries nobody accepted (MYK9-317)', () => {
    const counts = countUKCNoseworkEntries([
      makeEntry({ id: 'accepted', entryStatus: 'confirmed' }),
      makeEntry({ id: 'withdrawn', entryStatus: 'withdrawn' }),
      makeEntry({ id: 'absent', entryStatus: 'absent', isDayOfShow: true }),
      makeEntry({ id: 'declined', entryStatus: 'not_accepted' }),
      makeEntry({ id: 'draft', entryStatus: 'draft' }),
      makeEntry({ id: 'unpaid', entryStatus: 'pending-payment', isDayOfShow: true }),
      makeEntry({ id: 'lapsed', entryStatus: 'promotion-expired' }),
      makeEntry({ id: 'waitlisted', entryStatus: 'waitlisted' }),
      makeEntry({
        id: 'unreviewed-online',
        entryStatus: 'submitted',
        entrySource: REPORT_ENTRY_SOURCE.UKC_ONLINE,
      }),
    ]);

    // Withdrawn and absent dogs held an accepted entry and stay counted (MYK9-445).
    expect(counts).toEqual({
      dayOfShowEntries: 1,
      onlineEntries: 0,
      preEntries: 2,
      totalEntries: 3,
    });
  });

  it('splits entries into UKC online, pre-entry, and day-of-show buckets', () => {
    expect(countUKCNoseworkEntries(reportProps.entries)).toEqual({
      dayOfShowEntries: 2,
      onlineEntries: 1,
      preEntries: 2,
      totalEntries: 5,
    });
  });

  it('does not infer UKC online source from myK9 payment method', () => {
    expect(countUKCNoseworkEntries([makeEntry({ paymentMethod: 'online' })])).toEqual({
      dayOfShowEntries: 0,
      onlineEntries: 0,
      preEntries: 1,
      totalEntries: 1,
    });
  });
});

describe('buildUKCNoseworkTrialReportValues', () => {
  it('maps report props into the official UKC Nosework Trial Report field names', () => {
    expect(buildUKCNoseworkTrialReportValues(reportProps)).toEqual({
      checkboxes: {
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberOne]: true,
      },
      text: {
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubName]: 'Demo Nosework Club',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubId]: 'UKC-4821',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.city]: 'Springfield',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.state]: 'IL',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.dayOfShowEntries]: 2,
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.dayOfShowSubtotal]: '8.00',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.eventDate]: '6/12/2026',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.grandTotalDue]: '16.00',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.onlineEntries]: 1,
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.onlineSubtotal]: '4.00',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.preEntries]: 2,
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.preEntrySubtotal]: '8.00',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.totalEntries]: 5,
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.timeTrialStarted]: '9:00 AM',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.conclusionOfLastClass]: '3:30 PM',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonName]: 'Alex Chairperson',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonAddress]: '1 Chair Way',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonCity]: 'Springfield',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonState]: 'IL',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonZip]: '62701',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonPhone]: '2175551000',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonEmail]: 'chair@example.com',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryName]: 'Sam Secretary',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryAddress]: '2 Secretary Ave',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryCity]: 'Decatur',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryState]: 'IL',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryZip]: '62521',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryPhone]: '2175552000',
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryEmail]: 'secretary@example.com',
      },
    });
  });

  it('falls back to the class times only when the trial has none of its own (MYK9-3835)', () => {
    const times = (trial: Record<string, string>) => {
      const text = buildUKCNoseworkTrialReportValues({
        showId: 'show-1',
        showName: 'Show',
        trial: { date: '2027-01-09', name: 'Trial 1', trialNumber: '1', judgeName: '', ...trial },
        entries: [],
        sortOrder: 'armband',
      }).text!;
      return [
        text[UKC_NOSEWORK_TRIAL_REPORT_FIELDS.timeTrialStarted],
        text[UKC_NOSEWORK_TRIAL_REPORT_FIELDS.conclusionOfLastClass],
      ];
    };

    const fromClasses = { classStartTime: '8:05 AM', classEndTime: '4:10 PM' };
    expect(times(fromClasses)).toEqual(['8:05 AM', '4:10 PM']);
    expect(times({ ...fromClasses, actualStartTime: '8:00 AM', actualEndTime: '4:30 PM' })).toEqual(
      ['8:00 AM', '4:30 PM']
    );
  });

  it('omits fields that require missing source data while preserving zero totals', () => {
    const values = buildUKCNoseworkTrialReportValues({
      ...reportProps,
      clubName: undefined,
      entries: [],
      trial: undefined,
      ukcTrialReportContext: null,
    });

    expect(values.checkboxes).toEqual({});
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubName);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.eventDate);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubId);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.city);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonName);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryName);
    expect(values.text).not.toHaveProperty(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.timeTrialStarted);
    expect(values.text).toMatchObject({
      [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.dayOfShowEntries]: 0,
      [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.grandTotalDue]: '0.00',
      [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.preEntries]: 0,
      [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.totalEntries]: 0,
    });
  });

  it('ticks neither trial-number box on a single-trial day', () => {
    const values = buildUKCNoseworkTrialReportValues({
      ...reportProps,
      trial: { ...reportProps.trial, dayTrialNumber: undefined },
    });

    expect(values.checkboxes).toEqual({});
  });

  it('ticks neither trial-number box when the trial is a third same-day trial (no box 3)', () => {
    const values = buildUKCNoseworkTrialReportValues({
      ...reportProps,
      trial: { ...reportProps.trial, dayTrialNumber: 3 },
    });

    expect(values.checkboxes).toEqual({});
  });

  describe('the filled PDF checkbox fields', () => {
    async function fillTemplate(dayTrialNumber: number | undefined) {
      const templateBytes = new Uint8Array(
        await readFile(resolve(repoRoot, 'docs/UKC-forms/NW-TrialReport.pdf'))
      );
      const filledBytes = await fillPdfForm(
        templateBytes,
        buildUKCNoseworkTrialReportValues({
          ...reportProps,
          trial: { ...reportProps.trial, dayTrialNumber },
        })
      );
      const pdf = await PDFDocument.load(filledBytes);
      return pdf.getForm();
    }

    it("Trial 1 of a two-trial day ticks the form's box 1, not box 2", async () => {
      const form = await fillTemplate(1);

      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberOne).isChecked()).toBe(
        true
      );
      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberTwo).isChecked()).toBe(
        false
      );
    });

    it("Trial 2 of a two-trial day ticks the form's box 2, not box 1 (MYK9-827)", async () => {
      const form = await fillTemplate(2);

      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberOne).isChecked()).toBe(
        false
      );
      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberTwo).isChecked()).toBe(
        true
      );
    });

    it('a single-trial day ticks neither box', async () => {
      const form = await fillTemplate(undefined);

      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberOne).isChecked()).toBe(
        false
      );
      expect(form.getCheckBox(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberTwo).isChecked()).toBe(
        false
      );
    });

    it('fills the rest of the mapped text fields', async () => {
      const form = await fillTemplate(1);

      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubName).getText()).toBe(
        'Demo Nosework Club'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.eventDate).getText()).toBe(
        '6/12/2026'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.onlineEntries).getText()).toBe('1');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.preEntries).getText()).toBe('2');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.dayOfShowEntries).getText()).toBe(
        '2'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.totalEntries).getText()).toBe('5');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.grandTotalDue).getText()).toBe(
        '16.00'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.clubId).getText()).toBe('UKC-4821');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.city).getText()).toBe(
        'Springfield'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.state).getText()).toBe('IL');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.timeTrialStarted).getText()).toBe(
        '9:00 AM'
      );
      expect(
        form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.conclusionOfLastClass).getText()
      ).toBe('3:30 PM');
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonName).getText()).toBe(
        'Alex Chairperson'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.chairpersonZip).getText()).toBe(
        '62701'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryName).getText()).toBe(
        'Sam Secretary'
      );
      expect(form.getTextField(UKC_NOSEWORK_TRIAL_REPORT_FIELDS.secretaryZip).getText()).toBe(
        '62521'
      );
    });
  });
});
