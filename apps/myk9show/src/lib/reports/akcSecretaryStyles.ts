/**
 * MYK9-3734: AKC's Trial Secretary Report has more questions than fit on one Letter sheet at the
 * shared form spacing, so it is tightened here. Separate from REPORT_STYLES, which is past the
 * file-length ceiling, and written into the report document by `renderReportToHtml`.
 */
export const AKC_SECRETARY_STYLES = `
.akc-secretary .report-header { margin-bottom: 8px; }
.akc-secretary .form-section { margin-bottom: 8px; }
.akc-secretary p { margin-top: 0; margin-bottom: 4px; }
.akc-secretary .form-table { margin-bottom: 6px; }
.akc-secretary .form-table td { padding: 1px 8px; }
.akc-secretary .form-field-row { margin-bottom: 4px; }
.akc-secretary .form-blank-lines { margin-top: 0; }
.akc-secretary .form-blank-line { min-height: 18px; margin-bottom: 2px; }
.akc-secretary .form-signature-section { margin-top: 8px; padding-top: 8px; }
.akc-secretary .signature-line { margin-bottom: 8px; }
.akc-secretary .report-footer { margin-top: 8px; }
`;
