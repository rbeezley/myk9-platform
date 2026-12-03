import { resolveReportPayer } from '../reportPayer';
import type { ReportDbEntry } from '@/lib/reports/types';

const row = (fields: Record<string, unknown>) => fields as unknown as ReportDbEntry;

describe('resolveReportPayer', () => {
  it('takes the entry form payer, by id, over the entry handler', () => {
    expect(
      resolveReportPayer(
        row({
          handler_id: 'hal',
          handler_person: { first_name: 'Hal', last_name: 'Jones' },
          registration: { handler_id: 'gina', payer: { first_name: 'Gina', last_name: 'Jones' } },
        })
      )
    ).toEqual({ payerId: 'gina', payerName: 'Gina Jones' });
  });

  it('names a formless entry from its own handler person row', () => {
    expect(
      resolveReportPayer(
        row({ handler_id: 'hal', handler_person: { first_name: 'Hal', last_name: 'Jones' } })
      )
    ).toEqual({ payerId: 'hal', payerName: 'Hal Jones' });
  });

  it('returns the id with no name when the handler person row is missing', () => {
    expect(resolveReportPayer(row({ handler_id: 'hal', handler: 'Someone Else' }))).toEqual({
      payerId: 'hal',
    });
  });

  it('never names a form payer from the entry handler', () => {
    expect(
      resolveReportPayer(
        row({
          handler_id: 'hal',
          handler_person: { first_name: 'Hal', last_name: 'Jones' },
          registration: { handler_id: 'gina', payer: null },
        })
      )
    ).toEqual({ payerId: 'gina' });
    expect(
      resolveReportPayer(
        row({
          handler_id: 'hal',
          handler_person: { first_name: 'Hal', last_name: 'Jones' },
          registration: { handler_id: 'hal', payer: null },
        })
      )
    ).toEqual({ payerId: 'hal' });
  });

  it('keeps an entry whose form could not be read with that form, not its handler', () => {
    expect(
      resolveReportPayer(
        row({
          handler_id: 'hal',
          handler_person: { first_name: 'Hal', last_name: 'Jones' },
          registration_id: 'form-1',
        })
      )
    ).toEqual({ payerId: 'registration:form-1' });
  });

  it('returns nothing for an entry with no form and no handler id', () => {
    expect(resolveReportPayer(row({ handler: 'Free Text' }))).toEqual({});
  });
});
