/**
 * Styles for ReportBrand (MYK9-3830). The mark and name are no taller and no
 * wider than the 16px name they replaced, so no report gains a page and a long
 * centred title does not run into them.
 */
export const REPORT_BRAND_STYLES = `
.report-brand {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 13px;
  font-weight: bold;
  line-height: 18px;
  letter-spacing: -0.3px;
  color: #000;
}

.report-brand-mark {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.report-header .report-brand,
.akc-head .report-brand {
  position: absolute;
  left: 0;
  top: 0;
}

.report-brand-flyer {
  gap: 6px;
  font-size: 22px;
  line-height: 26px;
}

.report-brand-flyer .report-brand-mark {
  width: 26px;
  height: 26px;
}
`.trim();
