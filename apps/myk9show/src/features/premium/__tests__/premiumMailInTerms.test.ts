import { describe, it, expect } from 'vitest';
import { generatedPremium } from './fixtures/generatedPremium';
import type { GeneratedPremium } from '@/types/premium-types';
import { buildPremiumFacts } from '../premiumFacts';
import { parseGeneratedPremium } from '../premiumPublishSchema';

function premium(edit: (p: GeneratedPremium) => void = () => {}): GeneratedPremium {
  const p = generatedPremium();
  p.org = 'AKC';
  p.club.name = 'Topeka Kennel Club';
  p.show.preEntryFee = 25;
  p.show.acceptChecks = true;
  p.show.juniorHandlerFee = 15;
  p.secretary.name = 'Sam Lee';
  p.secretary.mailingAddress = 'PO Box 9\nTopeka, KS';
  edit(p);
  return p;
}
const terms = (p: GeneratedPremium) =>
  Object.fromEntries(buildPremiumFacts(p).showTerms.map(t => [t.label, t.text]));

describe('mail-in details and junior handler fee (MYK9-3722)', () => {
  it('states the junior fee, the payee and where to mail', () => {
    expect(terms(premium())).toEqual({
      'Junior Handler Fee': '$15 per entry, or the regular fee if that is lower.',
      'Entries by Mail':
        'Make checks payable to Topeka Kennel Club.\nMail entry forms and fees to:\nSam Lee\nPO Box 9\nTopeka, KS',
    });
  });

  it('tells nobody to mail fees when the show takes no checks', () => {
    const t = terms(premium(p => (p.show.acceptChecks = false)));
    expect(t).not.toHaveProperty('Entries by Mail');
    expect(t).not.toHaveProperty('Checks');
  });

  it('keeps the payee when there is no mailing address', () => {
    const t = terms(premium(p => (p.secretary.mailingAddress = null)));
    expect(t['Checks']).toBe('Make checks payable to Topeka Kennel Club.');
    expect(t['Entries by Mail']).toBeUndefined();
  });

  it.each([
    ['unset', null],
    ['zero', 0],
  ])('prints no junior fee when it is %s', (_, fee) => {
    expect(terms(premium(p => (p.show.juniorHandlerFee = fee)))).not.toHaveProperty(
      'Junior Handler Fee'
    );
  });

  // It reads only the junior fee itself, so a draft that lacks class fees says the same.
  it('states the same terms whatever the other prices are', () => {
    const p = premium(q => {
      q.show.juniorHandlerFee = 25;
      q.show.preEntryFee = null;
    });
    expect(terms(p)['Junior Handler Fee']).toBe(
      '$25 per entry, or the regular fee if that is lower.'
    );
  });

  it('prints no junior fee on an ASCA premium', () => {
    expect(terms(premium(p => (p.org = 'ASCA')))).not.toHaveProperty('Junior Handler Fee');
  });

  it('prints nothing for a show with none of it', () => {
    const p = premium(q => {
      q.show.acceptChecks = false;
      q.show.juniorHandlerFee = null;
      q.secretary.mailingAddress = '  ';
    });
    expect(terms(p)).toEqual({});
  });

  it('survives the publish schema', () => {
    expect(parseGeneratedPremium(premium()).show.juniorHandlerFee).toBe(15);
  });
});
