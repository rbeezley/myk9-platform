import { describe, expect, it } from 'vitest';
import { buildFieldGuideHtml, type FieldGuideEmailData } from './fieldGuide-email';

function makeData(overrides: Partial<FieldGuideEmailData> = {}): FieldGuideEmailData {
  return {
    clubName: 'Heartland Scent Work Club',
    clubEstablished: null,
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
    ],
    runCount: 1,
    totalFeesFormatted: '$30.00',
    receiptNumber: '2027-0137',
    venue: '100 Dog Show Lane',
    doorsTime: '7:00 AM',
    firstClassTime: '8:30 AM',
    parkingNotes: null,
    hospitalityNotes: null,
    cratingNotes: null,
    secretaryEmail: 'secretary@example.org',
    secretaryPhone: null,
    trialUrl: 'https://myk9show.com/my-shows',
    trialChairName: 'Priya Raman',
    trialChairTitle: 'Trial Chairman',
    memberClubLanguage: '',
    licenseLanguage: 'Licensed by the American Kennel Club.',
    ...overrides,
  };
}

describe('buildFieldGuideHtml', () => {
  it('prints the entry number, dog, run with its armband and total', () => {
    const html = buildFieldGuideHtml(makeData());
    for (const text of [
      'Your entry number is 2027-0137',
      'Your entry is confirmed.',
      "Heartland's Juniper Trail",
      'Container Novice',
      '>114<',
      '$30.00',
      'Licensed by the American Kennel Club.',
    ]) {
      expect(html).toContain(text);
    }
  });

  it('leaves the entry number line out when there is none', () => {
    expect(buildFieldGuideHtml(makeData({ receiptNumber: null }))).not.toContain(
      'Your entry number'
    );
  });

  it('shows a hosted club logo and no image when there is none or it is a data URL', () => {
    expect(
      buildFieldGuideHtml(makeData({ clubLogoUrl: 'https://cdn.example.org/logo.png' }))
    ).toContain('<img src="https://cdn.example.org/logo.png"');
    expect(buildFieldGuideHtml(makeData())).not.toContain('<img');
    expect(
      buildFieldGuideHtml(makeData({ clubLogoUrl: 'data:image/png;base64,AA' }))
    ).not.toContain('<img');
  });

  it('uses pine by default and keeps text readable on a light club color', () => {
    expect(buildFieldGuideHtml(makeData())).toContain('bgcolor="#23533a"');
    const light = buildFieldGuideHtml(makeData({ accentColor: '#ffe680' }));
    // A light fill takes dark text, on the masthead and the footer alike.
    expect(light).toContain(
      'bgcolor="#ffe680" style="padding:22px 32px;background:#ffe680;color:#1d2b3a;"'
    );
  });

  it('escapes what the club and exhibitor typed', () => {
    const html = buildFieldGuideHtml(makeData({ clubName: '<script>x</script>' }));
    expect(html).not.toContain('<script>x');
  });
});
