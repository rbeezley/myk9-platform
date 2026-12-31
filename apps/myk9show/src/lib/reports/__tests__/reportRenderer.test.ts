import postcss from 'postcss';
import { describe, it, expect } from 'vitest';
import { renderReportToHtml } from '../reportRenderer';
import { AKC_SECRETARY_STYLES } from '../akcSecretaryStyles';
import { CATALOG_STYLES } from '../catalogStyles';
import { REPORT_STYLES } from '../reportStyles';

describe('renderReportToHtml', () => {
  it('produces a complete HTML document with DOCTYPE declaration', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toMatch(/^<!DOCTYPE html>/i);
    expect(result).toContain('<html');
    expect(result).toContain('</html>');
  });

  it('includes opening and closing html tags with lang attribute', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toContain('<html lang="en">');
    expect(result).toContain('</html>');
  });

  it('includes head with charset meta and title', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toContain('<meta charset="UTF-8">');
    expect(result).toContain('<title>Report Preview</title>');
  });

  it('inlines the print stylesheet', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toContain('<style>');
    expect(result).toContain('</style>');
    // Key @page rule from REPORT_STYLES
    expect(result).toContain('@page');
    expect(result).toContain('size: letter');
  });

  it('inlines the full REPORT_STYLES constant', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toContain(REPORT_STYLES);
  });

  // MYK9-3734: without these the AKC Trial Secretary Report can spill onto a second sheet.
  it('inlines the compact AKC Trial Secretary Report styles', () => {
    expect(renderReportToHtml('<p>test</p>')).toContain(AKC_SECRETARY_STYLES);
  });

  it('inlines the marked-catalog styles that make the initials footer repeat', () => {
    const result = renderReportToHtml('<p>test</p>');
    expect(result).toContain(CATALOG_STYLES);
    // The initials line repeats because every catalog page is its own `.report-page`,
    // which starts a new sheet and holds its footer at the bottom.
    expect(REPORT_STYLES).toMatch(
      /\.report-page \+ \.report-page\s*\{\s*page-break-before: always/
    );
    expect(CATALOG_STYLES).toMatch(/\.akc-body\s*\{[^}]*flex: 1/);
  });

  it('includes the provided content in the body', () => {
    const content = '<div class="report-page"><h1>Results Sheet</h1></div>';
    const result = renderReportToHtml(content);
    expect(result).toContain(content);
  });

  it('wraps content inside body tags', () => {
    const content = '<p>hello</p>';
    const result = renderReportToHtml(content);
    expect(result).toContain(`<body>\n  ${content}\n</body>`);
  });

  it('handles multi-page content with all pages present in output', () => {
    const page1 = '<div class="report-page">Page 1</div>';
    const page2 = '<div class="report-page">Page 2</div>';
    const page3 = '<div class="report-page">Page 3</div>';
    const content = `${page1}${page2}${page3}`;
    const result = renderReportToHtml(content);
    expect(result).toContain('Page 1');
    expect(result).toContain('Page 2');
    expect(result).toContain('Page 3');
  });

  it('handles empty content gracefully', () => {
    const result = renderReportToHtml('');
    expect(result).toMatch(/^<!DOCTYPE html>/i);
    expect(result).toContain('<body>');
    expect(result).toContain('</body>');
  });
});

describe('REPORT_STYLES', () => {
  it('contains @page rule with letter size', () => {
    expect(REPORT_STYLES).toContain('@page');
    expect(REPORT_STYLES).toContain('size: letter');
    expect(REPORT_STYLES).toContain('margin: 0.4in');
  });

  it('keeps a print margin on both layers: @page and the report page (MYK9-886)', () => {
    // With `padding: 0` in print the only margin was @page's, so any print
    // path that ignores @page margins printed edge to edge. Parsed rather than
    // grepped: the LAST print declaration for .report-page is the one that
    // wins, and the @page margin must be on the @page rule itself.
    const root = postcss.parse(REPORT_STYLES);
    const pageMargins: string[] = [];
    root.walkAtRules('page', rule =>
      rule.walkDecls('margin', decl => void pageMargins.push(decl.value))
    );
    const printPaddings: string[] = [];
    root.walkAtRules('media', media => {
      if (!media.params.includes('print')) return;
      media.walkRules(rule => {
        if (!rule.selectors.includes('.report-page')) return;
        rule.walkDecls(/^padding/, decl => void printPaddings.push(decl.value));
      });
    });
    expect(pageMargins).toEqual(['0.4in']);
    expect(printPaddings.at(-1)).toBe('0.2in');
  });

  it('sizes a printed flyer page inside the @page printable box so it never spills a sheet (MYK9-894)', () => {
    // Letter is 11in tall but @page margins leave 11 - 2*0.4 = 10.2in. The
    // screen rule's 11in min-height overflowed that, printing 4 sheets for the
    // 2-page flyer. The winning (last) print min-height must fit the box, and
    // consecutive flyer pages must still break onto separate sheets.
    const root = postcss.parse(REPORT_STYLES);
    const pageMargins: string[] = [];
    root.walkAtRules('page', rule =>
      rule.walkDecls('margin', decl => void pageMargins.push(decl.value))
    );
    const printableIn = 11 - 2 * parseFloat(pageMargins[0] ?? '');
    const printMinHeights: string[] = [];
    root.walkAtRules('media', media => {
      if (!media.params.includes('print')) return;
      media.walkRules(rule => {
        if (!rule.selectors.includes('.flyer-page')) return;
        rule.walkDecls('min-height', decl => void printMinHeights.push(decl.value));
      });
    });
    const winning = printMinHeights.at(-1) ?? '';
    expect(winning).toMatch(/^[\d.]+in$/);
    expect(parseFloat(winning)).toBeLessThanOrEqual(printableIn);

    const breaks: string[] = [];
    root.walkRules(rule => {
      if (!rule.selectors.includes('.flyer-page + .flyer-page')) return;
      rule.walkDecls('page-break-before', decl => void breaks.push(decl.value));
    });
    expect(breaks).toEqual(['always']);
  });

  it('contains report-page class with font and color settings', () => {
    expect(REPORT_STYLES).toContain('.report-page');
    expect(REPORT_STYLES).toContain('font-family');
    expect(REPORT_STYLES).toContain('Arial');
    expect(REPORT_STYLES).toContain('#000');
    expect(REPORT_STYLES).toContain('#fff');
  });

  it('contains page-break-before rule for batch mode', () => {
    expect(REPORT_STYLES).toContain('page-break-before: always');
  });

  it('contains report-header and report-logo styles', () => {
    expect(REPORT_STYLES).toContain('.report-header');
    expect(REPORT_STYLES).toContain('.report-logo');
  });

  it('contains report-table styles with 11px font', () => {
    expect(REPORT_STYLES).toContain('.report-table');
    expect(REPORT_STYLES).toContain('border-collapse: collapse');
    expect(REPORT_STYLES).toContain('11px');
  });

  it('contains table header styles with gray background', () => {
    expect(REPORT_STYLES).toContain('.report-table th');
    expect(REPORT_STYLES).toContain('#f0f0f0');
    expect(REPORT_STYLES).toContain('uppercase');
    expect(REPORT_STYLES).toContain('10px');
  });

  it('contains alternating row background color', () => {
    expect(REPORT_STYLES).toContain('#fafafa');
  });

  it('contains checkbox-square style', () => {
    expect(REPORT_STYLES).toContain('.checkbox-square');
    expect(REPORT_STYLES).toContain('14px');
  });

  it('contains qualified-text in black', () => {
    expect(REPORT_STYLES).toMatch(/\.qualified-text\s*\{[^}]*color:\s*#000/);
  });

  it('carries none of the old green (MYK9-3830)', () => {
    expect(renderReportToHtml('')).not.toMatch(/#(14b8a6|f0fdfa|e0f2f0)/i);
  });

  it('contains nq-text with red color', () => {
    expect(REPORT_STYLES).toContain('.nq-text');
    expect(REPORT_STYLES).toContain('#ef4444');
  });

  it('contains report-footer with flex layout', () => {
    expect(REPORT_STYLES).toContain('.report-footer');
    expect(REPORT_STYLES).toContain('space-between');
  });

  it('contains scoresheet-specific styles', () => {
    expect(REPORT_STYLES).toContain('.scoresheet-header');
    expect(REPORT_STYLES).toContain('.scoresheet-entries');
    expect(REPORT_STYLES).toContain('.scoresheet-entry-row');
  });

  it('contains media print overrides for color preservation', () => {
    expect(REPORT_STYLES).toContain('@media print');
    expect(REPORT_STYLES).toContain('-webkit-print-color-adjust: exact');
  });
});
