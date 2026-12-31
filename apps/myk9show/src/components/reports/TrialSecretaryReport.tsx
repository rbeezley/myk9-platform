import React from 'react';
import { formatTrialLabel } from '@myk9/core';
import type { ReportProps } from '@/lib/reports/types';
import { formatReportDate } from '@/lib/reports/reportUtils';
import { trialJudgeNames } from '@/lib/reports/trialJudges';
import {
  AKC_TRIAL_SECRETARY_CANONICAL_FORM,
  entriesAtClosing,
  resolveAKCTrialSecretaryReportPolicy,
} from '@/features/organization-forms/akcTrialSecretaryReportPolicy';
import { ReportBrand } from './ReportBrand';

const YesNo: React.FC = () => (
  <span style={{ whiteSpace: 'nowrap', marginRight: '8px' }}>
    <span className="form-checkbox">☐ Yes</span> <span className="form-checkbox">☐ No</span>
  </span>
);

const WriteIn: React.FC<{ labels: string[] }> = ({ labels }) => (
  <div className="form-field-row">
    {labels.map(label => (
      <React.Fragment key={label}>
        <span className="form-inline-label">{label}:</span>
        <span className="signature-blank" />
      </React.Fragment>
    ))}
  </div>
);

const BlankLines: React.FC<{ count: number }> = ({ count }) => (
  <div className="form-blank-lines">
    {Array.from({ length: count }, (_, line) => (
      <div key={line} className="form-blank-line" />
    ))}
  </div>
);

/** MYK9-3734: the lines and questions follow AKC's form JSW001 (docs/mySWT/SW-TSReport.pdf). */
export const TrialSecretaryReport: React.FC<ReportProps> = props => {
  const { showName, clubName, trial, entries, officials } = props;
  const secretaryName = officials?.secretary?.name;
  const trialDate = trial?.date ? formatReportDate(trial.date) : '___________';
  const judgeName = trialJudgeNames(props).join(', ') || '___________';
  const policy = resolveAKCTrialSecretaryReportPolicy(trial?.date, entries);

  return (
    <div className="report-page akc-secretary">
      <div className="report-header">
        <ReportBrand />
        <h1 className="report-title">Report of Scent Work Trial</h1>
        <p className="report-subtitle">AKC Trial Secretary Report</p>
      </div>

      <div className="form-section">
        <p style={{ fontSize: '10px' }}>{AKC_TRIAL_SECRETARY_CANONICAL_FORM.timing}</p>
        <p className="form-address">Send to: {AKC_TRIAL_SECRETARY_CANONICAL_FORM.address}</p>
      </div>

      {!policy.ok && (
        <div className="form-section" role="alert">
          {policy.recovery}
        </div>
      )}

      <table className="form-table">
        <tbody>
          <tr>
            <td className="form-label">Name of Club:</td>
            <td className="form-value">{clubName ?? showName ?? '___________'}</td>
          </tr>
          <tr>
            <td className="form-label">Date of Trial:</td>
            <td className="form-value">{trialDate}</td>
          </tr>
          <tr>
            <td className="form-label">Event #:</td>
            <td className="form-value">{trial?.eventNumber?.trim()}</td>
          </tr>
          <tr>
            <td className="form-label">Trial Number:</td>
            <td className="form-value">
              {trial
                ? formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
                : '___'}
            </td>
          </tr>
          <tr>
            <td className="form-label">Judge Name:</td>
            <td className="form-value">{judgeName}</td>
          </tr>
          <tr>
            <td className="form-label">
              Total # of Entries at closing (excluding non-regular classes):
            </td>
            <td className="form-value">{entriesAtClosing(entries).length}</td>
          </tr>
          <tr>
            <td className="form-label">
              − # Withdrawn Entries after closing (Judge Change or Bitch in Season only):
            </td>
            <td className="form-value">{policy.ok ? policy.excludedRuns : ''}</td>
          </tr>
          <tr>
            <td className="form-label">= # of Entries for which service fees are due:</td>
            <td className="form-value">{policy.ok ? policy.paidRuns : ''}</td>
          </tr>
          {policy.ok && (
            <tr>
              <td className="form-label" colSpan={2}>
                {`$${policy.formattedRate} per run × ${policy.paidRuns} paid runs = $${policy.formattedTotal} Total Service Fees`}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="form-section">
        <p className="form-question">
          Did all of the Judges receive prior approval by the American Kennel Club to judge the
          class(es) they judged at this event?
        </p>
        <p className="form-question">
          <YesNo />
          If no, name the judges below, giving the date on which you or the club received
          notification of their inability to judge, and stating the reason as reported to you.
        </p>
        <WriteIn labels={['Name', 'Date Notified', 'Reason']} />
        <p className="form-question">
          If AKC approval was not obtained for any substitute Judge, give below the name and address
          of the person(s) selected to judge in place of the scheduled judge(s).
        </p>
        <WriteIn labels={['Name', 'Address']} />
      </div>

      <div className="form-section">
        <p className="form-question">
          Were there any complaints against the judge(s)? <YesNo />
          If yes, please send details to: The American Kennel Club, Companion Events, Scent Work
          Director, PO Box 900068, Raleigh, NC 27675-9068
        </p>
      </div>

      <div className="form-section">
        <p className="form-question">
          Were any written protests filed with the Event Committee? <YesNo />
          If yes, state the decision reached by the Committee:
        </p>
        <BlankLines count={2} />
      </div>

      <div className="form-section">
        <p className="form-question">
          Were there any dog aggression issues at this event? <YesNo />
          If yes, please record the dog’s registered name and registration number here along with a
          brief description of the situation. Also, file the necessary paperwork with the AKC:
        </p>
        <BlankLines count={3} />
      </div>

      <div className="form-signature-section">
        <div className="signature-line">
          <span className="signature-label">Superintendent or Event Secretary – Please Print:</span>
          <span className="signature-blank" style={{ fontSize: '11px' }}>
            {secretaryName}
          </span>
        </div>
        <div className="signature-line">
          <span className="signature-label">Trial Secretary Signature:</span>
          <span className="signature-blank" />
          <span className="form-inline-label">Date:</span>
          <span className="signature-blank" />
        </div>
      </div>

      <p style={{ fontSize: '10px' }}>
        <strong>Payment Method:</strong> Checks or money order payable to:{' '}
        <strong>The American Kennel Club</strong>. In compliance with PCI regulations, the American
        Kennel Club (AKC) no longer accepts credit card information on paper forms. Please submit
        payment by check or money order.
      </p>

      <div className="report-footer">
        <div>Form {AKC_TRIAL_SECRETARY_CANONICAL_FORM.revision}</div>
        <div className="footer-right">Generated by myK9Show — Page 1 of 1</div>
      </div>
    </div>
  );
};
