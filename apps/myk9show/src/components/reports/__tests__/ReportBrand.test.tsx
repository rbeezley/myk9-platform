import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReportEntry } from '@/lib/reports/types';
import { renderReportToHtml } from '@/lib/reports/reportRenderer';
import { AKCScentWorkTransferFormPreview } from '../AKCScentWorkTransferFormPreview';
import { ReportBrand } from '../ReportBrand';

const reportsDir = resolve(__dirname, '..');
const publicDir = resolve(__dirname, '../../../../public');
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('ReportBrand (MYK9-3830)', () => {
  it('draws the header mark inline, so it prints with the network off', () => {
    const html = renderToStaticMarkup(<ReportBrand />);
    expect(html).toContain('<svg');
    expect(html).toContain('#c96442');
    expect(html).toContain('<span>myK9Show</span>');
    expect(html).not.toMatch(/<img|url\(|href=/);
  });

  it('keeps the same paths as public/brand-mark.svg', () => {
    const paths = [...squash(renderToStaticMarkup(<ReportBrand />)).matchAll(/ d="([^"]+)"/g)];
    const source = squash(readFileSync(join(publicDir, 'brand-mark.svg'), 'utf8'));
    expect(paths).toHaveLength(2);
    for (const [, d] of paths) expect(source).toContain(d);
  });

  it('is styled in the report document', () => {
    expect(renderReportToHtml('')).toContain('.report-brand-mark');
  });

  it('is taken out of the flow in every header that holds it, so no page grows', () => {
    const headers = new Set(
      readdirSync(reportsDir)
        .filter(name => name.endsWith('.tsx'))
        .flatMap(name => [
          ...readFileSync(join(reportsDir, name), 'utf8').matchAll(
            /className="([\w-]+)">\s*<ReportBrand \/>/g
          ),
        ])
        .map(match => match[1])
    );
    expect(headers).toContain('akc-head');
    const doc = renderReportToHtml('');
    const positioned = doc.match(/([^{}]*\.report-brand)\s*\{[^}]*position:\s*absolute/)?.[1];
    for (const header of headers) expect(positioned).toContain(`.${header} .report-brand`);
  });

  it('is the only place a report writes the name as a heading', () => {
    const handWritten = readdirSync(reportsDir)
      .filter(name => name.endsWith('.tsx') && name !== 'ReportBrand.tsx')
      .filter(name =>
        /className="(report-logo|flyer-brand-name)">\s*myK9Show/.test(
          readFileSync(join(reportsDir, name), 'utf8')
        )
      );
    expect(handWritten).toEqual([]);
  });

  it('stays off the AKC transfer form', () => {
    const entry = { id: 'e1', dogId: 'd1' } as ReportEntry;
    const html = renderToStaticMarkup(
      <AKCScentWorkTransferFormPreview showName="Show" entries={[entry]} sortOrder="armband" />
    );
    expect(html).toContain('<div class="report-logo">AKC</div>');
    expect(html).not.toContain('report-brand');
  });
});
