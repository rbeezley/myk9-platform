import { formatFee } from '@/utils/format';
import { NO_ENTRY_FORM } from './financialReportForms';
import {
  formMethodDetail,
  type FormMoneyFooter,
  type FormMoneyMethodBucket,
  type FormMoneyRow,
} from '@/features/financial/formMoney';

/** Owner decision 5: never print $0 for money that could not be read. */
export const MONEY_NEEDS_CONNECTION =
  'Money totals need a connection. Reconnect and open the report again.';

/** MYK9-2710: the read refused a link it cannot trust; a connection would not help. */
export const MONEY_LINKS_REFUSED =
  "Money totals can't be printed: some of this show's entries or card orders are linked to another show or don't line up. No total is shown rather than a wrong one.";

export function MoneyUnavailable({ refused = false }: { refused?: boolean }) {
  return (
    <p role="status" className="report-warning">
      {refused ? MONEY_LINKS_REFUSED : MONEY_NEEDS_CONNECTION}
    </p>
  );
}

/**
 * MYK9-2710: money the totals leave out, said once above them: old entries with no entry form
 * (their desk money is never inferred), and Stripe service-fee refunds (not entry money).
 */
export function MoneyNotIncluded({
  formlessEntries,
  formlessListed,
  serviceFeeRefundedCents,
}: {
  /** The server's count of entries with no form, deleted ones included. */
  formlessEntries: number;
  /**
   * How many of them print as lines under NO_ENTRY_FORM. The rest have no line here (deleted,
   * or a superseded move-up source); the read does not say which, so neither does the notice.
   */
  formlessListed: number;
  serviceFeeRefundedCents: number;
}) {
  if (formlessEntries === 0 && serviceFeeRefundedCents === 0) return null;
  return (
    <div role="status" className="report-warning">
      {formlessEntries > 0 && (
        <p>
          {formlessEntries === 1
            ? '1 entry has no entry form, so any money recorded on it is not in these totals.'
            : `${formlessEntries} entries have no entry form, so any money recorded on them is not in these totals.`}{' '}
          {formlessListed >= formlessEntries ? (
            <>They are listed under &ldquo;{NO_ENTRY_FORM}&rdquo;.</>
          ) : formlessListed > 0 ? (
            <>
              {formlessListed} of them {formlessListed === 1 ? 'is' : 'are'} listed under &ldquo;
              {NO_ENTRY_FORM}&rdquo;; the other {formlessEntries - formlessListed}{' '}
              {formlessEntries - formlessListed === 1 ? 'is' : 'are'} not printed in this report.
            </>
          ) : (
            <>{formlessEntries === 1 ? 'It is' : 'They are'} not printed in this report.</>
          )}
        </p>
      )}
      {serviceFeeRefundedCents > 0 && (
        <p>
          Stripe also refunded {formatFee(serviceFeeRefundedCents / 100)} of service fees. Service
          fees are not entry money, so they are not in these totals.
        </p>
      )}
    </div>
  );
}

export function MethodBreakdownTable({ rows }: { rows: FormMoneyMethodBucket[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="catalog-exhibitor-group">
      <div className="catalog-exhibitor-header">Payment Method Breakdown</div>
      <table className="report-table">
        <thead>
          <tr>
            <th>Method</th>
            <th>Entry forms</th>
            <th>Net</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.key}>
              <td>{row.label}</td>
              <td>{row.forms > 0 ? row.forms : 'None'}</td>
              <td>{row.net == null ? 'Not recorded' : formatFee(row.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function methodParts(row: FormMoneyRow): string[] {
  return formMethodDetail(row).map(part =>
    part.net === null ? part.label : `${part.label} ${formatFee(part.net)}`
  );
}

/** Owner decision 1: the form's money, once, under its lines. */
export function FormFooter({
  payer,
  footer,
  row,
  classRefunds = [],
}: {
  payer: string;
  footer: FormMoneyFooter;
  row: FormMoneyRow;
  /** MYK9-2828: which class each one-class desk refund was for. */
  classRefunds?: readonly string[];
}) {
  const methods = methodParts(row);
  return (
    <div className="catalog-exhibitor-subtotal">
      {payer}: Collected {formatFee(footer.collected)} · Refunded {formatFee(footer.refunded)} ·
      Outstanding {formatFee(footer.outstanding)} · Net {formatFee(footer.net)}
      {methods.length > 0 && <div>{methods.join(' · ')}</div>}
      {classRefunds.map((label, index) => (
        <div key={`${index}:${label}`}>{label}</div>
      ))}
    </div>
  );
}
