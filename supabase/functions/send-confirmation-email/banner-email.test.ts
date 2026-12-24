// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildBannerHtml, type BannerEmailData } from './banner-email';
import {
  contrastRatio,
  parseHex,
} from '../../../apps/myk9show/src/styles/__tests__/contrast-test-utils';

function makeData(overrides: Partial<BannerEmailData> = {}): BannerEmailData {
  return {
    brandColor: '#0d4d4f',
    clubName: 'Bexar County Kennel Club',
    clubCity: 'San Antonio, TX',
    clubEstablished: null,
    showTitle: 'Spring Scent Work Trial',
    dateRange: 'Jun 12–14, 2026',
    salutation: 'Ms. Patricia Holloway',
    dogName: "GCh. Ridgeway's Wandering Cooper, CGC",
    dogCallName: 'Cooper',
    dogBreed: 'GSP',
    dogSex: 'F',
    runs: [
      {
        numeral: 'I',
        dayLabel: 'Fri 12 Jun',
        classLabel: 'Excellent · Containers',
        judgeName: 'C. Beagles',
        armband: '142',
      },
    ],
    runCount: 1,
    totalFeesFormatted: '$25.00',
    receiptNumber: '2026-0137',
    venue: null,
    doorsTime: null,
    firstClassTime: null,
    parkingNotes: null,
    hospitalityNotes: null,
    cratingNotes: null,
    secretaryEmail: 'secretary@bckc.org',
    secretaryPhone: null,
    trialUrl: null,
    trialChairName: null,
    trialChairTitle: null,
    memberClubLanguage: 'A member club of the American Kennel Club',
    licensingLines: [],
    ...overrides,
  };
}

describe('buildBannerHtml', () => {
  it('produces an HTML document with the show title', () => {
    const html = buildBannerHtml(makeData());
    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toContain('Spring Scent Work Trial');
  });

  it('renders the default flag color in the masthead background', () => {
    const html = buildBannerHtml(makeData({ brandColor: '#0d4d4f' }));
    expect(html).toContain('background:#0d4d4f');
  });

  it('honors a custom per-club brand color', () => {
    const html = buildBannerHtml(makeData({ brandColor: '#7a1f1f' }));
    expect(html).toContain('background:#7a1f1f');
  });

  it('falls back to the default flag when brand color is malformed', () => {
    const html = buildBannerHtml(makeData({ brandColor: 'not-a-hex' }));
    expect(html).toContain('background:#0d4d4f');
  });

  it('uses white text on the default dark teal masthead', () => {
    const html = buildBannerHtml(makeData({ brandColor: '#0d4d4f' }));
    expect(html).toContain('color:#ffffff');
  });

  it('uses ink text on a very light per-club color', () => {
    const html = buildBannerHtml(makeData({ brandColor: '#fafaaa' }));
    expect(html).toContain('color:#111111');
  });

  it('renders no background-clip: text (Outlook safety)', () => {
    const html = buildBannerHtml(makeData());
    expect(html).not.toContain('background-clip:text');
    expect(html).not.toContain('-webkit-background-clip');
  });

  it('renders no italic styles (Banner discipline)', () => {
    const html = buildBannerHtml(makeData());
    expect(html).not.toContain('font-style:italic');
  });

  it('escapes user-controlled fields against HTML injection', () => {
    const html = buildBannerHtml(
      makeData({
        clubName: '<script>alert(1)</script>',
        showTitle: '"OnLoad" trial & co.',
      })
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;OnLoad&quot;');
    expect(html).toContain('co.');
  });

  it('renders the confirmation number only when there is one', () => {
    expect(buildBannerHtml(makeData())).toContain('Confirmation number 2026-0137');
    const without = buildBannerHtml(makeData({ receiptNumber: null }));
    expect(without).not.toContain('Confirmation number');
    expect(without).toContain('Your entry is confirmed');
  });

  it('shows the shared armband in the band, and none when runs differ', () => {
    expect(buildBannerHtml(makeData({ armband: '142' }))).toContain('Armband 142');
    expect(buildBannerHtml(makeData({ armband: null }))).not.toContain('Armband 142');
  });

  it('marks a club by its hosted logo, else by its initials', () => {
    const logo = buildBannerHtml(makeData({ clubLogoUrl: 'https://x.test/logo.png' }));
    expect(logo).toContain('src="https://x.test/logo.png"');
    expect(buildBannerHtml(makeData())).toContain('>BCK</span>');
  });

  it('includes the runs table with armband for each row', () => {
    const html = buildBannerHtml(
      makeData({
        runs: [
          {
            numeral: 'I',
            dayLabel: 'Fri 12 Jun',
            classLabel: 'Containers',
            judgeName: 'C. Beagles',
            armband: '142',
          },
          {
            numeral: 'II',
            dayLabel: 'Sat 13 Jun',
            classLabel: 'Interiors',
            judgeName: 'C. Beagles',
            armband: null,
          },
        ],
      })
    );
    expect(html).toContain('142');
    expect(html).toContain('—'); // null armband fallback
  });
});

/**
 * MYK9-765: a light club color must never leave text unreadable. Measured from the inline styles
 * the builder writes, with the app's independent WCAG helper, never the derivation's own maths.
 */
describe('buildBannerHtml — text contrast for any club flag (MYK9-765)', () => {
  const AA = 4.5;
  const FLAGS = ['#0d4d4f', '#1a5fb4', '#e01b24', '#ff7800', '#33d17a', '#f5c211'];
  const HEX = '#[0-9a-fA-F]{6}';
  const ratio = (fg: string, bg: string) => contrastRatio(parseHex(fg), parseHex(bg));
  const full = () =>
    makeData({
      trialUrl: 'https://x.test',
      trialChairTitle: 'Chair',
      armband: '142',
      venue: 'Show Barn',
    });

  /**
   * Every text color the email writes, against the surface it sits on: the nearest enclosing
   * background, read by walking the parsed document.
   */
  function painted(html: string) {
    const out: { text: string; fg: string; bg: string }[] = [];
    const open: { tag: string; fg?: string; bg?: string }[] = [];
    const body = html.slice(html.indexOf('<body')).replace(/<!--[\s\S]*?-->/g, '');
    for (const [token, closing, tag, attrs] of body.matchAll(/<(\/?)(\w+)([^>]*)>|[^<]+/g)) {
      if (!tag) {
        const fg = [...open].reverse().find(el => el.fg)?.fg;
        const bg = [...open].reverse().find(el => el.bg)?.bg ?? '#ffffff';
        if (token.trim() && fg) out.push({ text: token.trim(), fg, bg });
      } else if (closing) {
        open.splice(open.map(el => el.tag).lastIndexOf(tag));
      } else if (!['br', 'img', 'meta', 'hr'].includes(tag)) {
        const style = /style="([^"]*)"/.exec(attrs)?.[1] ?? '';
        const read = (prop: string) =>
          new RegExp(`(?:^|;)\\s*${prop}:\\s*(${HEX})`).exec(style)?.[1];
        open.push({ tag, fg: read('color'), bg: read('background') });
      }
    }
    return out;
  }

  it('harness: known answers, and it sees the band, the dog card and the footer', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    const seen = painted(buildBannerHtml(full()));
    expect(seen.length).toBeGreaterThanOrEqual(20);
    expect(new Set(seen.map(p => p.bg))).toContain('#f0eeea');
    expect(seen.map(p => p.text)).toEqual(expect.arrayContaining(['The dog', 'Armband 142']));
  });

  it.each(FLAGS)('%s: every text color below the band reaches 4.5:1', flag => {
    const failing = painted(buildBannerHtml({ ...full(), brandColor: flag }))
      .filter(p => p.bg !== flag && ratio(p.fg, p.bg) < AA)
      .map(p => `${p.text}: ${p.fg} on ${p.bg}`);
    expect(failing).toEqual([]);
  });

  it.each(FLAGS)('%s: the band headline, armband box and button read', flag => {
    const html = buildBannerHtml({ ...full(), brandColor: flag });
    const h1 = new RegExp(`<h1 style="[^"]*color:(${HEX})`).exec(html)?.[1];
    expect(ratio(h1!, flag)).toBeGreaterThanOrEqual(AA);
    const box = new RegExp(`background:(${HEX});[^"]*color:(${HEX});">Armband`).exec(html);
    expect(ratio(box![2]!, box![1]!)).toBeGreaterThanOrEqual(AA);
    const button = new RegExp(`background:(${HEX});color:(${HEX});padding:15px`).exec(html);
    expect(ratio(button![2]!, button![1]!)).toBeGreaterThanOrEqual(AA);
  });
});
