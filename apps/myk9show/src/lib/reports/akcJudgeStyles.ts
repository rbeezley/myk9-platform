/**
 * MYK9-3799: AKC's Judge's Report is two pages, four boxed questions on each side of the break.
 * Spacing is tightened so each half fits one Letter sheet. Written into the report document by
 * `renderReportToHtml`.
 */
export const AKC_JUDGE_STYLES = `
.akc-judge .report-header { margin-bottom: 8px; }
.akc-judge p { margin-top: 0; margin-bottom: 4px; }
.akc-judge .form-table { margin-bottom: 6px; }
.akc-judge .form-table td { padding: 2px 8px; }
.akc-judge .form-section { border: 1px solid #000; padding: 4px 8px; margin-bottom: 0; }
.akc-judge .form-section + .form-section { border-top: 0; }
.akc-judge .form-blank-line { min-height: 20px; margin-bottom: 2px; }
.akc-judge .form-checkbox-row { flex-wrap: wrap; margin-bottom: 2px; }
.akc-judge .akc-judge-materials { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 16px; }
.akc-judge .akc-judge-materials .form-label { display: inline-block; width: 80px; }
.akc-judge .akc-judge-materials .form-checkbox { margin-right: 10px; font-size: 11px; }
.akc-judge .form-signature-section { margin-top: 12px; padding-top: 8px; }
.akc-judge .signature-line { margin-bottom: 8px; }
.akc-judge .report-footer { margin-top: 10px; }
`;
