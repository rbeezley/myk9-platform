import { describe, expect, it } from 'vitest';
import { clubColors, contrastRatio } from './club-color';
import { buildHeritageHtml, type HeritageEmailData } from './heritage-email';

const BASE: HeritageEmailData = {
  clubName: 'Heartland Scent Work Club',
  clubEstablished: '1947',
  clubCity: 'Tulsa, OK',
  showTitle: 'Heartland Scent Work Classic',
  dateRange: 'February 5–6, 2027',
  salutation: 'Sam',
  dogName: "Heartland's Juniper Trail",
  dogCallName: 'Juniper',
  dogBreed: 'Belgian Tervuren',
  dogSex: 'Female',
  runs: [
    {
      numeral: '1',
      dayLabel: 'Fri, Feb 5',
      classLabel: 'Container Novice',
      judgeName: 'D. Whitfield',
      armband: '114',
    },
    {
      numeral: '2',
      dayLabel: 'Sat, Feb 6',
      classLabel: 'Interior Advanced',
      judgeName: 'M. Lee',
      armband: '114',
    },
  ],
  runCount: 2,
  totalFeesFormatted: '$60.00',
  receiptNumber: 'MK9-000137',
  armband: '114',
  venue: '100 Dog Show Lane\nTulsa, Oklahoma',
  doorsTime: '7:00 AM',
  firstClassTime: '8:30 AM',
  parkingNotes: 'East lot, free',
  hospitalityNotes: 'Coffee and lunch orders',
  cratingNotes: 'Barn aisle',
  secretaryEmail: 'secretary@example.org',
  secretaryPhone: '(918) 555-0142',
  trialUrl: 'https://myk9show.com/my-shows',
  trialChairName: 'Priya Raman',
  trialChairTitle: 'Trial Chairman',
  memberClubLanguage: 'Licensed by the American Kennel Club.',
  licensingLines: [],
  secretaryNote: 'Gate opens at 6:30.',
};

const EMPTY: HeritageEmailData = {
  ...BASE,
  clubEstablished: null,
  clubCity: null,
  dogCallName: null,
  dogBreed: null,
  dogSex: null,
  receiptNumber: null,
  armband: null,
  venue: null,
  doorsTime: null,
  firstClassTime: null,
  parkingNotes: null,
  hospitalityNotes: null,
  cratingNotes: null,
  secretaryEmail: null,
  secretaryPhone: null,
  trialUrl: null,
  trialChairName: null,
  trialChairTitle: null,
  secretaryNote: null,
};

describe('buildHeritageHtml (MYK9-3401)', () => {
  it('states the confirmation number and armband in the framed masthead, never an entry number', () => {
    const html = buildHeritageHtml(BASE);
    expect(html).toContain('Confirmation number MK9-000137');
    expect(html).toContain('<b>Armband 114</b>');
    expect(html).not.toMatch(/entry number/i);
    expect(html).not.toContain('Receipt MK9-000137');
  });

  it('carries every fact of the entry', () => {
    const html = buildHeritageHtml(BASE);
    for (const text of [
      'Your entry is confirmed',
      'Heartland Scent Work Classic',
      'February 5–6, 2027',
      'Juniper',
      'Belgian Tervuren',
      'Container Novice',
      'Judge: D. Whitfield',
      'Interior Advanced',
      'M. Lee',
      '2 runs',
      'Entry fees:',
      '$60.00',
      '100 Dog Show Lane<br/>Tulsa, Oklahoma',
      'East lot, free',
      'Barn aisle',
      'Gate opens at 6:30.',
      'mailto:secretary@example.org',
      '(918) 555-0142',
      'https://myk9show.com/my-shows',
      'Priya Raman',
      'Est. 1947 · Tulsa, OK',
      'Licensed by the American Kennel Club.',
    ]) {
      expect(html).toContain(text);
    }
  });

  it('draws a crest of initials, or the hosted logo when there is one', () => {
    expect(buildHeritageHtml(BASE)).toContain('>HSW</div>');
    const withLogo = buildHeritageHtml({ ...BASE, clubLogoUrl: 'https://x.test/logo.png' });
    expect(withLogo).toContain('src="https://x.test/logo.png"');
    expect(withLogo).not.toContain('>HSW</div>');
  });

  it('keeps lettering readable with a light club color', () => {
    const colors = clubColors('#ffe066', '#8a1818', '#f8f4ea');
    expect(contrastRatio(colors.ink, '#f8f4ea')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.fill, colors.onFill)).toBeGreaterThanOrEqual(4.5);
    const html = buildHeritageHtml({ ...BASE, accentColor: '#ffe066' });
    expect(html).toContain(`color:${colors.ink};`);
    expect(html).toContain(`background:${colors.fill};color:${colors.onFill};`);
    // A light color stays as the button's background, under dark lettering, and never as text.
    expect(html).not.toContain('color:#ffe066');
  });

  it('escapes what people typed', () => {
    const html = buildHeritageHtml({
      ...BASE,
      clubName: '<script>x</script>',
      dogName: '<img src=y>',
      showTitle: 'A & B',
    });
    expect(html).not.toContain('<script>x');
    expect(html).not.toContain('<img src=y>');
    expect(html).toContain('A &amp; B');
  });

  it('leaves out what is not known, with no "undefined" or "null"', () => {
    const html = buildHeritageHtml(EMPTY);
    expect(html).not.toMatch(/undefined|>null<|Confirmation number|Armband <|See your entries/);
    expect(html).not.toContain('Est.');
    expect(html).not.toContain('On the day');
  });

  it('is table based, so Outlook lays it out', () => {
    const html = buildHeritageHtml(BASE);
    expect(html).not.toMatch(/display\s*:\s*(flex|grid)/);
    expect(html).not.toContain('<svg');
  });
});
