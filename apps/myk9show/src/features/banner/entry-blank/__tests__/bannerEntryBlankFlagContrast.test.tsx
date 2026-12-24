/**
 * MYK9-786: what the Banner entry-blank PDF actually RENDERS for a light club
 * flag. MYK9-765 made the landing page and email paint `flagText`; the PDF
 * still painted the raw flag as text on paper (yellow #f5c211 is 1.59:1).
 *
 * `@react-pdf/renderer` is replaced by DOM stand-ins that carry each
 * element's style object, so the test reads the style props the real
 * renderer would receive. For every text node it resolves the colour and the
 * surface beneath it (nearest ancestor `backgroundColor`, compositing any
 * opacity) and measures with the repo's independent WCAG helper.
 */
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import {
  composite,
  contrastRatio,
  parseHex,
  type RgbColor,
} from '@/styles/__tests__/contrast-test-utils';
import { deriveBannerBrandColors } from '../../hooks/useBannerBrandColor';
import { BannerEntryBlankDocument } from '../BannerEntryBlankDocument';

type PdfStyle = Record<string, string | number | undefined>;

vi.mock('@react-pdf/renderer', () => {
  const el =
    (kind: string) =>
    ({ children, style }: { children?: ReactNode; style?: PdfStyle }) => (
      <div data-pdf={kind} data-style={JSON.stringify(style ?? {})}>
        {children}
      </div>
    );
  return {
    Document: el('document'),
    Page: el('page'),
    View: el('view'),
    Text: el('text'),
    Image: () => null,
    StyleSheet: { create: (s: unknown) => s },
    Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
  };
});

const AA = 4.5;
/** The same spread as bannerFlagContrast.test.ts (issue flags + edges). */
const FLAGS = [
  '#0d4d4f',
  '#1a5fb4',
  '#e01b24',
  '#ff7800',
  '#33d17a',
  '#f5c211',
  '#ffffff',
  '#fafaf8',
  '#dcdcdc',
  '#c8c8c8',
  '#000000',
  '#00ffff',
] as const;

/** Every pre-filled branch on: checked trials and levels, a total, a method. */
function filledProps(brandColor: string) {
  const base = buildEntryBlankProps({
    show: {
      name: 'Spring Scent Work Trial',
      start_date: '2026-06-12',
      end_date: '2026-06-14',
      entry_close_date: '2026-06-03',
      pre_entry_fee: 25,
      organization: 'AKC',
    },
    trials: [
      {
        id: 'trial-1',
        date: '2026-06-12',
        trial_number: 'I',
        display_order: 1,
        timezone: 'America/Chicago',
      },
    ],
    classes: [
      { id: 'c-1', trial_id: 'trial-1', element: 'Containers', level: 'Novice', name: 'C' },
    ],
    judges: [{ trial_id: 'trial-1', judgeName: 'C. Beagles' }],
    club: { name: 'Bexar County Kennel Club' },
    secretary: {
      name: 'James Nakamura',
      poBox: 'PO Box 4421',
      cityStateZip: 'San Antonio, TX 78212',
      email: 'secretary@bckc.org',
    },
  });
  return {
    ...base,
    accentColor: brandColor,
    trials: base.trials.map(t => ({ ...t, checked: true })),
    levelCells: base.levelCells.map(c => ({ ...c, checked: true })),
    fees: { ...base.fees, totalAmount: '$47.00', paymentMethod: 'check' as const },
  };
}

function styleOf(node: Element): PdfStyle {
  return JSON.parse(node.getAttribute('data-style') ?? '{}') as PdfStyle;
}

/** Nearest ancestor-or-self value of a style property. */
function inherited(node: Element, prop: string): string | undefined {
  for (let n: Element | null = node; n; n = n.parentElement) {
    const v = n.hasAttribute('data-style') ? styleOf(n)[prop] : undefined;
    if (typeof v === 'string') return v;
  }
  return undefined;
}

function opacityOf(node: Element): number {
  let alpha = 1;
  for (let n: Element | null = node; n; n = n.parentElement) {
    const v = n.hasAttribute('data-style') ? styleOf(n).opacity : undefined;
    if (typeof v === 'number') alpha *= v;
  }
  return alpha;
}

/** The page has no fill of its own, and react-pdf's default text color is black. */
const PAGE = '#ffffff';
const BLACK = '#000000';

/** Every text node, with its contrast against the surface beneath it. */
function paintedTexts(container: HTMLElement) {
  return [...container.querySelectorAll('[data-pdf="text"]')].map(node => {
    const color = inherited(node, 'color') ?? BLACK;
    const surface = inherited(node, 'backgroundColor') ?? PAGE;
    const bg: RgbColor = parseHex(surface);
    return {
      text: node.textContent ?? '',
      color,
      surface,
      ratio: contrastRatio(composite(parseHex(color), opacityOf(node), bg), bg),
    };
  });
}

function borderColors(container: HTMLElement): Set<string> {
  const found = new Set<string>();
  for (const node of container.querySelectorAll('[data-pdf]')) {
    const style = styleOf(node);
    for (const prop of ['borderColor', 'borderTopColor', 'borderBottomColor', 'borderLeftColor']) {
      const v = style[prop];
      if (typeof v === 'string') found.add(v);
    }
  }
  return found;
}

describe.each(FLAGS)('Banner entry blank with flag %s', flag => {
  const colors = deriveBannerBrandColors(flag);
  const blank = () => render(<BannerEntryBlankDocument {...filledProps(flag)} />);

  it('paints every text on paper at 4.5:1 or better', () => {
    const onPaper = paintedTexts(blank().container).filter(p => p.surface === PAGE);
    expect(onPaper.map(p => p.text)).toContain('1. Particulars of the dog');
    expect(onPaper.filter(p => p.ratio < AA)).toEqual([]);
  });

  it('paints flag-hued headings in flagText, never the raw flag when it is too light', () => {
    const headings = paintedTexts(blank().container).filter(p => /^\d\. /.test(p.text));
    expect(headings).toHaveLength(6);
    expect(new Set(headings.map(p => p.color))).toEqual(new Set([colors.flagText]));
  });

  it('paints the trial numerals in flagText too, and no text on paper in the raw flag', () => {
    const onPaper = paintedTexts(blank().container).filter(p => p.surface === PAGE);
    expect(onPaper.find(p => p.text === 'I')?.color).toBe(colors.flagText);
    const rawFlag = onPaper.filter(p => p.color === colors.flag && colors.flag !== colors.flagText);
    expect(rawFlag).toEqual([]);
  });

  it('keeps the club flag on the band and the section rules', () => {
    const { container } = blank();
    expect(paintedTexts(container).some(p => p.surface === colors.flag)).toBe(true);
    expect(borderColors(container).has(colors.flag)).toBe(true);
  });
});
