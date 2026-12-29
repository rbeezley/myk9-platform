import type { GeneratedPremium } from '@/types/premium-types';
import type { PremiumRegistryStatementFact } from './premiumFacts';
import { premiumPrintableDayOfFee } from './premiumEntryTerms';

/**
 * MYK9-3722: what an exhibitor entering by mail needs, and the junior handler fee. Built from
 * what the show already records; a fact with nothing recorded prints nothing.
 */
export function buildMailInTerms(data: GeneratedPremium): PremiumRegistryStatementFact[] {
  const { show, club, secretary } = data;
  const terms: PremiumRegistryStatementFact[] = [];

  // ASCA shows have no junior tier. The server charges the lower of the junior fee and the
  // entry's own price, so a junior fee no price exceeds is never charged and does not print.
  const junior = show.juniorHandlerFee ?? 0;
  const dearest = Math.max(
    show.preEntryFee ?? 0,
    premiumPrintableDayOfFee(show) ?? 0,
    ...(data.trials ?? []).flatMap(trial => (trial.classes ?? []).map(c => c.entryFee ?? 0))
  );
  if (data.org !== 'ASCA' && junior > 0 && junior < dearest) {
    const amount = Number.isInteger(junior) ? junior : junior.toFixed(2);
    terms.push({ label: 'Junior Handler Fee', text: `$${amount} per entry` });
  }

  // The payee is the hosting club, as the entry screen tells an exhibitor paying by check.
  const payee = club.name?.trim();
  const checks = show.acceptChecks && payee ? `Make checks payable to ${payee}.` : null;
  // An address alone is no invitation to mail (MYK9-2065): AKC wants it on every premium. Mail
  // instructions print only when the show takes checks, the way a mailed entry pays.
  const name = secretary.name?.trim();
  const address = secretary.mailingAddress?.trim();
  if (show.acceptChecks && name && address) {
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
