import { resolveReportPayer } from '../reportPayer';
import type { ReportDbEntry } from '@/lib/reports/types';

const row = (fields: Record<string, unknown>) => fields as unknown as ReportDbEntry;

describe('resolveReportPayer', () => {
  it('takes the entry form payer, by id, over the entry handler', () => {
    expect(
      resolveReportPayer(
        row({
          handler_id: 'hal',
          registration: { handler_id: 'gina', payer: { first_name: 'Gina', last_name: 'Jones' } },
        }),
        'Hal Jones'
      )
    ).toEqual({ payerId: 'gina', payerName: 'Gina Jones' });
  });

  it('falls back to the entry own handler when it has no form', () => {
    expect(resolveReportPayer(row({ handler_id: 'hal' }), 'Hal Jones')).toEqual({
      payerId: 'hal',
      payerName: 'Hal Jones',
    });
  });

  it('never prints the handler name for a different payer whose name is unknown', () => {
    expect(
      resolveReportPayer(
        row({ handler_id: 'hal', registration: { handler_id: 'gina', payer: null } }),
        'Hal Jones'
      )
    ).toEqual({ payerId: 'gina' });
  });

  it('uses the handler name when the form payer is the handler and no name came back', () => {
    expect(
      resolveReportPayer(
        row({ handler_id: 'hal', registration: { handler_id: 'hal', payer: null } }),
        'Hal Jones'
      )
    ).toEqual({ payerId: 'hal', payerName: 'Hal Jones' });
  });

  it('keeps an entry whose form could not be read with that form, not its handler', () => {
    expect(
      resolveReportPayer(row({ handler_id: 'hal', registration_id: 'form-1' }), 'Hal Jones')
    ).toEqual({ payerId: 'registration:form-1' });
  });
});
