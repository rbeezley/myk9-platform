import { describe, expect, it } from 'vitest';
import { buildPosterHtml, type PosterEmailData } from './poster-email';

function makeData(overrides: Partial<PosterEmailData> = {}): PosterEmailData {
  return {
    clubName: 'Bexar County Kennel Club',
    clubCity: 'San Antonio, TX',
    clubEstablished: null,
    showTitle: 'Spring Scent Work Trial',
    dateRange: 'Jun 12–14, 2026',
    salutation: 'Sarah',
    armband: '247',
    dogName: "CH Cedarwood's Risen on Pointe RN",
    dogCallName: 'Pointe',
    dogBreed: 'German Shorthaired Pointer',
    dogSex: 'F',
    runs: [
      {
        numeral: '01',
        dayLabel: 'FRI JUN 12',
        classLabel: 'EX · Containers',
        judgeName: 'C. Beagles',
        armband: '247',
      },
    ],
    runCount: 1,
    totalFeesFormatted: '$25.00',
    receiptNumber: '2026-0137',
    venue: 'Live Oak Civic Center',
    doorsTime: '7:00 AM',
    firstClassTime: '8:30 AM',
    parkingNotes: 'Free · on site',
    hospitalityNotes: 'Coffee & tacos at check-in',
    cratingNotes: 'Ballroom',
    secretaryEmail: 'secretary@bckc.org',
    secretaryPhone: null,
    trialUrl: 'https://myk9show.com/bckc-spring-2026',
    trialChairName: 'Sarah Whitman',
    trialChairTitle: 'Trial Chair · BCKC',
    memberClubLanguage: 'A member club of the American Kennel Club',
    licensingLines: ['License №2026-2841'],
    ...overrides,
  };
}

describe('buildPosterHtml', () => {
  it('produces an HTML document with the show title', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toContain('Spring Scent Work Trial');
  });

  it('uses the public Poster page paper and navy', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toContain('background:#f1e4c6');
    expect(html).toContain('#1d2b3a');
  });

  it('renders the "You\'re in!" headline', () => {
    expect(buildPosterHtml(makeData())).toContain('You&#8217;re in!');
  });

  it("draws the frame in the show's accent color, or the Poster green without one", () => {
    expect(buildPosterHtml(makeData({ accentColor: '#7a1f1f' }))).toContain('background:#7a1f1f');
    expect(buildPosterHtml(makeData())).toContain('background:#1f5c4a');
  });

  it('shows a hosted club logo and leaves out an uploaded data: one', () => {
    expect(buildPosterHtml(makeData({ clubLogoUrl: 'https://x.test/logo.png' }))).toContain(
      'src="https://x.test/logo.png"'
    );
    expect(buildPosterHtml(makeData({ clubLogoUrl: 'data:image/png;base64,AAAA' }))).not.toContain(
      '<img'
    );
  });

  it('renders the armband line in the hero when armband is supplied', () => {
    const html = buildPosterHtml(makeData({ armband: '247' }));
    // The ticket in the hero, not the runs table's Armband column.
    expect(html).toMatch(/Armband<br\/><span[^>]*>247<\/span>/);
  });

  it('asks for a withdrawal notice with no secretary contact to print', () => {
    const html = buildPosterHtml(makeData({ secretaryEmail: null, secretaryPhone: null }));
    expect(html).toContain('If you must withdraw');
    expect(html).toContain('so we can release your place.</div>');
  });

  it('omits the armband line when armband is null', () => {
    const html = buildPosterHtml(makeData({ armband: null }));
    // The runs table still has its Armband column; the ticket box is what goes.
    expect(html).not.toContain('Armband<br/>');
  });

  it('renders the receipt number when supplied, and leaves it out when null', () => {
    expect(buildPosterHtml(makeData())).toContain('1 run · Confirmation number 2026-0137');
    expect(buildPosterHtml(makeData({ receiptNumber: null }))).not.toContain('Confirmation number');
  });

  it('renders no mix-blend-mode (Outlook safety — ink-blot is omitted)', () => {
    const html = buildPosterHtml(makeData());
    expect(html).not.toContain('mix-blend-mode');
  });

  it('renders no -webkit-text-stroke (Outlook safety — outline text omitted)', () => {
    const html = buildPosterHtml(makeData());
    expect(html).not.toContain('-webkit-text-stroke');
  });

  it('renders no background-clip:text (Outlook safety)', () => {
    const html = buildPosterHtml(makeData());
    expect(html).not.toContain('background-clip:text');
    expect(html).not.toContain('-webkit-background-clip');
  });

  it('renders no italic type (Poster discipline)', () => {
    const html = buildPosterHtml(makeData());
    expect(html).not.toContain('font-style:italic');
  });

  it('renders the runs table with armband for each row', () => {
    const html = buildPosterHtml(
      makeData({
        runs: [
          {
            numeral: '01',
            dayLabel: 'Fri 12 Jun',
            classLabel: 'Containers',
            judgeName: 'C. Beagles',
            armband: '247',
          },
          {
            numeral: '03',
            dayLabel: 'Sat 13 Jun',
            classLabel: 'Interiors',
            judgeName: 'C. Beagles',
            armband: null,
          },
        ],
      })
    );
    expect(html).toContain('247');
    expect(html).toContain('—'); // null armband fallback
  });

  it('renders the on-the-day section when day data is supplied', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toContain('On the day');
    expect(html).toContain('Doors');
    expect(html).toContain('7:00 AM');
  });

  const NO_DAY_DATA = {
    doorsTime: null,
    firstClassTime: null,
    venue: null,
    parkingNotes: null,
    hospitalityNotes: null,
    cratingNotes: null,
  };

  it('omits the on-the-day section when no day data is supplied', () => {
    expect(buildPosterHtml(makeData(NO_DAY_DATA))).not.toContain('On the day');
  });

  it("still prints the secretary's note when there is no day data", () => {
    const html = buildPosterHtml(makeData({ ...NO_DAY_DATA, secretaryNote: 'Gate opens late.' }));
    expect(html).toContain('Gate opens late.');
  });

  it('renders the withdraw section with the secretary email link', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toContain('If you must withdraw');
    expect(html).toContain('mailto:secretary@bckc.org');
  });

  it('renders the CTA button when trialUrl is set', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toContain('See your entries in My Shows');
    expect(html).toContain('https://myk9show.com/bckc-spring-2026');
  });

  it('renders the trial-chair signoff when supplied', () => {
    const html = buildPosterHtml(makeData());
    expect(html).toContain('Sarah Whitman');
    expect(html).toContain('Trial Chair · BCKC');
  });

  it('renders the footer with the club, membership and licence lines', () => {
    const page = buildPosterHtml(makeData());
    // The footer alone: the club name is also in the masthead.
    const html = page.slice(page.lastIndexOf('class="mk-pad" bgcolor'));
    expect(html).toContain('Bexar County Kennel Club');
    expect(html).toContain('A member club of the American Kennel Club');
    expect(html).toContain('License №2026-2841');
  });

  it('escapes user-controlled fields against HTML injection', () => {
    const html = buildPosterHtml(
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
});
