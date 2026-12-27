/**
 * MYK9-1009 / MYK9-3646: styles for the AKC results catalog (Result Catalog).
 *
 * Separate from REPORT_STYLES, which is past the file-length ceiling, and
 * written into the report document by `renderReportToHtml`.
 *
 * Each page is its own `.report-page` (the component decides what fits), so the
 * class header, the judge's-initials line and "Page X of Y" are on every printed
 * page without relying on the browser's page footers.
 */
export const CATALOG_STYLES = `
.report-page.akc-page {
  display: flex;
  flex-direction: column;
  width: 8.1in;
  min-height: 10.4in;
  font-size: 11px;
  color: #222;
}

.akc-head {
  position: relative;
  text-align: center;
  margin-bottom: 10px;
}

.akc-head h1 {
  font-size: 22px;
  font-weight: normal;
  margin: 0;
}

.akc-club {
  display: flex;
  justify-content: space-between;
  font-size: 15px;
  margin-bottom: 3px;
}

.akc-facts {
  display: grid;
  grid-template-columns: 2fr 1.6fr 1.2fr;
  gap: 0 12px;
  border: 1px solid #000;
  padding: 7px 8px;
  font-size: 13px;
}

.akc-facts dl,
.akc-facts dd,
.akc-totals,
.akc-totals dd {
  margin: 0;
}

.akc-fact {
  display: grid;
  grid-template-columns: 76px 1fr;
  line-height: 1.6;
}

.akc-fact dt,
.akc-total dt,
.akc-label {
  color: #666;
}

.akc-body {
  flex: 1;
  border: 1px solid #000;
  margin-top: 8px;
  padding: 6px 4px;
}

.akc-totals {
  font-size: 12px;
  display: flex;
  justify-content: space-between;
  padding: 0 24px 6px 2px;
}

.akc-total {
  display: flex;
  align-items: center;
  gap: 8px;
}

.akc-total dd {
  border: 1px solid #999;
  min-width: 36px;
  text-align: center;
  padding: 1px 0;
}

.akc-dog {
  display: flex;
  gap: 8px;
  padding: 7px 4px;
  break-inside: avoid;
  page-break-inside: avoid;
}

.akc-dog:nth-of-type(even) {
  background: #f1f1f1;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.akc-place {
  flex: none;
  width: 34px;
  height: 34px;
  border: 1px solid #999;
  background: #fff;
  text-align: center;
  line-height: 34px;
  font-size: 15px;
  font-weight: bold;
}

.akc-grid {
  flex: 1;
  display: grid;
  grid-template-columns: 0.65in 1.45in 0.65in 1fr 0.75in;
  gap: 3px 6px;
  font-size: 12.5px;
  line-height: 1.25;
  align-content: start;
  overflow-wrap: anywhere;
}

.akc-armband,
.akc-call {
  font-weight: bold;
}

.akc-call {
  text-align: right;
  text-transform: uppercase;
}

.akc-wide {
  grid-column: span 2;
}

.akc-status {
  grid-column: span 3;
  font-size: 13.5px;
  margin-top: 5px;
}

.akc-time {
  margin-top: 5px;
}

.akc-faults {
  text-align: center;
  align-self: end;
}

.akc-reason {
  color: #222;
  font-weight: normal;
  font-style: italic;
  font-size: 10px;
}

.akc-foot {
  display: flex;
  gap: 48px;
  align-items: flex-end;
  padding-top: 14px;
}

.akc-initials {
  display: inline-block;
  width: 0.9in;
  border-bottom: 1px solid #000;
}

.akc-page-number {
  margin-left: auto;
}

.akc-flag {
  border: 1px solid #000;
  padding: 0 2px;
}

.catalog-notice {
  border: 2px solid #000;
  padding: 6px 8px;
  margin: 0 0 10px 0;
  font-size: 11px;
  font-weight: bold;
}

@media print {
  .report-page.akc-page {
    width: auto;
    min-height: 10in;
  }
}
`;
