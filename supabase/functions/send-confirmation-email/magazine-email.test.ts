import { describe, expect, it } from 'vitest';
import { buildMagazineHtml, type MagazineEmailData } from './magazine-email';

function makeData(overrides: Partial<MagazineEmailData> = {}): MagazineEmailData {
  return {
    clubName: 'Bexar County Kennel Club',
    clubEstablished: 'Est. 1947',
    clubCity: 'San Antonio, TX',
    showTitle: 'Spring Scent Work Trial',
    dateRange: '12–14 June 2026',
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
        armband: '247',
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
    licenseReference: 'License № 2026-2841',
    ...overrides,
  };
}

describe('buildMagazineHtml', () => {
  it('asks for a withdrawal notice with no secretary contact, as production emails have none', () => {
    const html = buildMagazineHtml(makeData({ secretaryEmail: null, secretaryPhone: null }));
    expect(html).toContain('If you must withdraw');
    expect(html).toContain('so we can release your place.</div>');
  });

  it('produces an HTML document with the show title', () => {
    const html = buildMagazineHtml(makeData());
    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toContain('Spring Scent Work Trial');
  });

  it('uses the public Magazine page paper and green', () => {
    const html = buildMagazineHtml(makeData());
    expect(html).toContain('background:#f7f3e6');
    expect(html).toContain('bgcolor="#17352c"');
  });

  it('shows a hosted club logo and leaves out an uploaded data: one', () => {
    expect(buildMagazineHtml(makeData({ clubLogoUrl: 'https://x.test/logo.png' }))).toContain(
      'src="https://x.test/logo.png"'
    );
    expect(
      buildMagazineHtml(makeData({ clubLogoUrl: 'data:image/png;base64,AAAA' }))
    ).not.toContain('<img');
  });

  // ─── Outlook safety (per reconciliation notes) ────────────────────────────

  it('renders NO background-clip: text anywhere (Outlook safety)', () => {
    const html = buildMagazineHtml(makeData());
    expect(html).not.toContain('background-clip:text');
    expect(html).not.toContain('background-clip: text');
    expect(html).not.toContain('-webkit-background-clip');
  });

  // ─── Content rendering ────────────────────────────────────────────────────

  it('renders the eyebrow "Confirmed · Entry № …" with the receipt number', () => {
    const html = buildMagazineHtml(makeData({ receiptNumber: '2026-0137' }));
    expect(html).toContain('Confirmed · Entry № 2026-0137');
  });

  it('falls back to "Confirmed · Entry received" when receipt number is null', () => {
    const html = buildMagazineHtml(makeData({ receiptNumber: null }));
    expect(html).toContain('Confirmed · Entry received');
  });

  it('renders the dog name and call-name byline', () => {
    const html = buildMagazineHtml(makeData());
    expect(html).toContain('GCh. Ridgeway');
    expect(html).toContain('&quot;Cooper&quot;');
  });

  it('counts the runs, and mentions armbands only when one is assigned', () => {
    expect(buildMagazineHtml(makeData())).toContain('dog, runs and armband number');
    const html = buildMagazineHtml(
      makeData({
        runCount: 3,
        runs: [
          {
            numeral: 'I',
            dayLabel: 'Fri 12 Jun',
            classLabel: 'Containers',
            judgeName: 'C. Beagles',
            armband: null,
          },
        ],
      })
    );
    expect(html).toContain('3 runs · Receipt');
    expect(html).toContain('Your dog and runs are below.');
  });

  // ─── Escaping ────────────────────────────────────────────────────────────

  it('escapes user-controlled fields against HTML injection', () => {
    const html = buildMagazineHtml(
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

  // ─── Conditional rendering ────────────────────────────────────────────────

  it('omits the On The Day block when no on-the-day fields are provided', () => {
    const html = buildMagazineHtml(makeData());
    expect(html).not.toContain('On the day');
  });

  it('renders the On The Day block when any on-the-day field is set', () => {
    const html = buildMagazineHtml(makeData({ doorsTime: '7:00 AM', firstClassTime: '8:30 AM' }));
    expect(html).toContain('On the day');
    expect(html).toContain('7:00 AM');
    expect(html).toContain('8:30 AM');
  });

  it('omits the CTA when trialUrl is null', () => {
    const html = buildMagazineHtml(makeData({ trialUrl: null }));
    expect(html).not.toContain('See your entries in My Shows');
  });

  it('renders the CTA when trialUrl is set', () => {
    const html = buildMagazineHtml(makeData({ trialUrl: 'https://myk9show.com/bckc-spring-2026' }));
    expect(html).toContain('See your entries in My Shows');
  });

  it('renders the license reference in the footer fine print', () => {
    const html = buildMagazineHtml(makeData({ licenseReference: 'License № 2026-2841' }));
    expect(html).toContain('License № 2026-2841');
  });

  it('omits the license reference when null', () => {
    const html = buildMagazineHtml(makeData({ licenseReference: null }));
    expect(html).not.toContain('License №');
  });

  it('renders the runs table with each row', () => {
    const html = buildMagazineHtml(
      makeData({
        runs: [
          {
            numeral: 'Friday T 1',
            dayLabel: 'Fri 12 Jun',
            classLabel: 'Containers',
            judgeName: 'C. Beagles',
            armband: '247',
          },
          {
            numeral: 'Saturday T 2',
            dayLabel: 'Sat 13 Jun',
            classLabel: 'Interiors',
            judgeName: 'C. Beagles',
            armband: null,
          },
        ],
      })
    );
    expect(html).toContain('Fri 12 Jun');
    expect(html).toContain('Sat 13 Jun');
    // The trial label prints exactly as stored (MYK9-713): never lowercased.
    expect(html).toContain('>Friday T 1<');
    expect(html).toContain('>Saturday T 2<');
    expect(html).not.toContain('saturday t 2');
    expect(html).toContain('—'); // null-armband fallback
  });

  it('renders production-shaped runs using numeral, not preview trialNumeral', () => {
    const html = buildMagazineHtml(
      makeData({
        runs: [
          {
            numeral: 'Saturday T 2',
            dayLabel: 'Sat 13 Jun',
            classLabel: 'Excellent · Interiors',
            judgeName: 'C. Beagles',
            armband: '314',
          },
        ],
      })
    );

    expect(html).toContain('>Saturday T 2<');
    expect(html).toContain('Excellent · Interiors');
    expect(html).toContain('314');
  });

  it('renders the trial chair signature when provided', () => {
    const html = buildMagazineHtml(
      makeData({ trialChairName: 'Sarah Whitman', trialChairTitle: 'Trial Chair · BCKC' })
    );
    expect(html).toContain('Sarah Whitman');
    expect(html).toContain('Trial Chair · BCKC');
    expect(html).toContain('See you on trial day,');
  });
});
