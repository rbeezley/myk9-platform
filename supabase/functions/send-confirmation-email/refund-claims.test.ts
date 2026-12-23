import { describe, expect, it } from 'vitest';
import { EMAIL_STYLES } from './email-style-registry';
import type { HeritageEmailData } from './heritage-email';
import { renderConfirmationEmail } from './renderConfirmationEmail';
import { registryEmailLanguage } from './registryLanguage';

// MYK9-3385: no confirmation email knows the show's withdrawal policy, so none may state one.

const data: HeritageEmailData = {
  clubName: 'Bexar County Kennel Club',
  clubEstablished: null,
  clubCity: 'San Antonio, TX',
  showTitle: 'Spring Scent Work Trial',
  dateRange: 'Jun 12-14, 2027',
  salutation: 'Pat',
  dogName: 'Cooper',
  dogCallName: 'Cooper',
  dogBreed: 'GSP',
  dogSex: 'F',
  runs: [
    {
      numeral: 'I',
      dayLabel: 'Sat Jun 12',
      classLabel: 'Excellent Interiors',
      judgeName: 'C. Beagles',
      armband: '314',
    },
  ],
  runCount: 1,
  totalFeesFormatted: '$25.00',
  receiptNumber: '2027-0137',
  venue: 'Live Oak Civic Center',
  doorsTime: '7:00 AM',
  firstClassTime: '8:30 AM',
  parkingNotes: null,
  hospitalityNotes: null,
  cratingNotes: null,
  secretaryEmail: 'secretary@example.org',
  secretaryPhone: '(210) 555-0142',
  trialUrl: 'https://myk9show.com/spring',
  trialChairName: 'Sarah Whitman',
  trialChairTitle: 'Trial Chair',
  memberClubLanguage: 'A member club of the American Kennel Club',
};

describe('confirmation emails make no refund claim', () => {
  it.each(EMAIL_STYLES)('%s', style => {
    const html = renderConfirmationEmail(
      data,
      { start_date: '2027-06-12', style },
      registryEmailLanguage('AKC')
    );
    expect(html).toContain('secretary@example.org');
    expect(html).not.toMatch(/refund/i);
    expect(html).not.toMatch(/draw is set/i);
  });
});
