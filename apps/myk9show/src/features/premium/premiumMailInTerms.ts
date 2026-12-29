import type { GeneratedPremium } from '@/types/premium-types';
import type { PremiumRegistryStatementFact } from './premiumFacts';

/**
 * MYK9-3722: what an exhibitor entering by mail needs, and the junior handler fee. Built from
 * what the show already records; a fact with nothing recorded prints nothing.
 */
export function buildMailInTerms(data: GeneratedPremium): PremiumRegistryStatementFact[] {
  const { show, club, secretary } = data;
  const terms: PremiumRegistryStatementFact[] = [];

  // ASCA shows have no junior tier, and a junior fee that is not below the pre-entry fee is
  // never charged (the server takes the lower of the two), so neither one prints.
  const junior = show.juniorHandlerFee ?? 0;
  if (data.org !== 'ASCA' && junior > 0 && (!show.preEntryFee || junior < show.preEntryFee)) {
    const amount = Number.isInteger(junior) ? junior : junior.toFixed(2);
    terms.push({ label: 'Junior Handler Fee', text: `$${amount} per entry` });
  }

  // The payee is the hosting club, as the entry screen tells an exhibitor paying by check.
  const payee = club.name?.trim();
  const checks = show.acceptChecks && payee ? `Make checks payable to ${payee}.` : null;
  const name = secretary.name?.trim();
  const address = secretary.mailingAddress?.trim();
  if (name && address) {
    const mailTo = `Mail entry forms and fees to:\n${name}\n${address}`;
    terms.push({
      label: 'Entries by Mail',
      text: [checks, mailTo].filter(Boolean).join('\n'),
    });
  } else if (checks) {
    terms.push({ label: 'Checks', text: checks });
  }
  return terms;
}
