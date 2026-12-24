/** MYK9-3401: what the invitation and the classes rows say, against Monogram's review faults. */
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { HeroBlock } from '../sections/HeroBlock';
import { StickyNav } from '../sections/StickyNav';

const HERO = {
  clubName: 'Heartland Scent Work Club',
  showName: 'Heartland Scent Work Classic',
  showSubtitle: 'AKC Licensed Trial · 4 Trials',
  trialStartDate: '2027-02-05',
  trialEndDate: '2027-02-06',
  entryCloseDate: '2099-01-29',
  timezone: 'America/Chicago',
  venue: 'Tulsa, OK',
  classesHref: null,
  entryWizardUrl: '/register',
};

describe('Heritage invitation', () => {
  it('sets the dates, place and fee inside the frame', () => {
    render(<HeroBlock {...HERO} fee={{ amount: '$30.00', dayOf: '$35.00' }} />);
    expect(screen.getByText('February 5–6')).toBeInTheDocument();
    expect(screen.getByText('2027 · Tulsa, OK')).toBeInTheDocument();
    expect(screen.getByText('per dog, per class')).toBeInTheDocument();
    expect(screen.getByText('AKC Licensed Trial · 4 Trials')).toBeInTheDocument();
    expect(screen.getByText(/\$35\.00 day of the trial/)).toBeInTheDocument();
  });

  it('says when some classes carry their own fee', () => {
    render(<HeroBlock {...HERO} fee={{ amount: '$30.00', classesDiffer: true }} />);
    expect(screen.getByText('some classes differ')).toBeInTheDocument();
    expect(screen.queryByText('per dog, per class')).not.toBeInTheDocument();
  });

  it('holds the strip Enter back until the invitation button has scrolled away', () => {
    render(<StickyNav entryWizardUrl="/register" showCta={false} />);
    expect(screen.queryByRole('link', { name: /enter this show/i })).not.toBeInTheDocument();
  });
});
