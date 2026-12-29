// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GeneratedPremium, PremiumStyle } from '@/types/premium-types';
import { threeDayPremium, UNASSIGNED_CLASS_PREFIX } from './fixtures/threeDayPremium';
import { getPremiumSportRules } from '@/features/registries';
import { formatPremiumClassLabel } from '../premiumClassLabel';
import { buildMailInTerms } from '../premiumMailInTerms';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

// The app test setup swaps @react-pdf for plain DOM; this file needs the real layout engine so
// it can see text that runs off a page, a blank page or a heading left alone at a page bottom.
vi.unmock('@react-pdf/renderer');

// MYK9-3125: The premium looked "truncated". Every style must lay out a show shaped like a real three-day trial
// (3 days, 4 judges, 4 elements, all levels, long narratives) with all of its text on the page.
const STYLES: PremiumStyle[] = [
  'monogram',
  'banner',
  'headline',
  'magazine',
  'poster',
  'gazette',
  'fieldGuide',
  'heritage',
];
const ORGS = ['AKC', 'UKC', 'ASCA'] as const;

const squash = (text: string) => text.replace(/[^a-z0-9]/gi, '').toLowerCase();

/** Every fact the fixture carries, each of which must reach the PDF whole. */
function expectedFacts(p: GeneratedPremium): string[] {
  const trialFacts = p.trials.flatMap(t => [
    t.eventNumber ?? '',
    ...t.judges.map(j => j.name),
    // Every class the trial runs is printed, so a class cannot vanish from the page unnoticed.
    // MYK9-3485: a trial with several judges lists classes once, in its grid: element columns, level and
    // section rows, and the classes with neither under it.
    ...t.classes.flatMap(c =>
      c.element
        ? [c.element, [c.level, c.section].filter(Boolean).join(' ')]
        : [formatPremiumClassLabel(c)]
    ),
  ]);
  return [
    p.show.name,
    p.show.venue ?? '',
    p.secretary.name ?? '',
    p.secretary.email ?? '',
    p.secretary.mailingAddress ?? '',
    // MYK9-3722: the mail-in details and junior handler fee.
    ...buildMailInTerms(p).map(term => term.text),
    p.officials.chairman?.name ?? '',
    p.officials.chairman?.email ?? '',
    p.officials.chairman?.mailingAddress ?? '',
    ...(p.officers ?? []).map(o => o.name),
    ...(p.committee ?? []),
    ...trialFacts,
    p.supplemental.vetClinic?.name ?? '',
    p.supplemental.vetClinic?.address ?? '',
    p.supplemental.vetClinic?.phone ?? '',
    ...p.supplemental.accommodations.flatMap(a => [a.name, a.address, a.phone]),
    // MYK9-3128: the venue profile's extra contacts print whole, in every style.
    p.supplemental.venueInfo?.emergencyLine ?? '',
    ...(p.supplemental.venueInfo?.hospitals ?? []).flatMap(h => [h.name, h.address, h.phone]),
    ...(p.supplemental.venueInfo?.campgrounds ?? []).flatMap(c => [c.name, c.address, c.phone]),
    ...(p.supplemental.venueInfo?.restaurants ?? []).flatMap(r => [r.name, r.address, r.phone]),
    p.supplemental.venueInfo?.directions ?? '',
    p.supplemental.hospitalityNotes ?? '',
    p.supplemental.awardsDescription ?? '',
    p.supplemental.additionalNotes ?? '',
    p.narratives.showHours,
    p.narratives.trialInformation,
    // MYK9-3126: the registry's standing rules print whole, in every style.
    ...getPremiumSportRules(p.org).flatMap(rule => [rule.label, rule.text]),
  ].filter(Boolean);
}

// Section headings across the eight styles; one alone at the bottom of a page is an orphan.
const HEADINGS = new Set(
  [
    'Entry Information',
    'Trial Secretary',
    'Trial Chairman',
    'Club Officers',
    'Event Committee',
    'Trials & Judges',
    'Trials and Judges',
    'Show Hours',
    'Trial Information',
    'Veterinary Services',
    'Accommodations',
    'Hospitality',
    'Awards',
    'Additional Information',
    'Entry',
    'Officials',
    'The Trial',
    'About the Trial',
    'On-Call Vet',
    'Notes',
    'Overview',
    'Officials',
    'Entry',
    'Schedule',
    'Location',
    'Judges',
    'Classes',
    'Fees',
    'Entry Methods',
    'Lodging',
    'Emergency Vet',
    'Emergency Line',
    'Judging Assignments',
    'Animal Hospitals',
    'Camping',
    'Directions',
    'Notices',
    'Rules & Procedures',
    'Rules',
  ].map(squash)
);

/** The most characters one style may set between two words of a fact (the poster cover puts the year in a show name). */
const MAX_INTERLEAVED = 6;

/**
 * True when the words of `fact` appear one after another in `text`, with at most a short token
 * between two of them; a word that is cut off, or one that lands far from the next, fails.
 */
function includesInOrder(text: string, fact: string): boolean {
  const words = fact.split(/\s+/).map(squash).filter(Boolean);
  let start = text.indexOf(words[0] ?? '');
  while (start >= 0) {
    let from = start + words[0].length;
    const ok = words.slice(1).every(word => {
      const at = text.indexOf(word, from);
      if (at < 0 || at - from > MAX_INTERLEAVED) return false;
      from = at + word.length;
      return true;
    });
    if (ok) return true;
    start = text.indexOf(words[0], start + 1);
  }
  return false;
}

// The footer ("Style: ...", "Created by myK9Show.com") sits inside the bottom 40 points of a page.
const FOOTER_BAND = 40;

function bodyWords(page: PdfPage) {
  return page.words.filter(w => w.top < page.height - FOOTER_BAND);
}

describe.each(STYLES)('premium layout, style %s (MYK9-3125)', style => {
  describe.each(ORGS)('org %s', org => {
    let premium: GeneratedPremium;
    let pages: PdfPage[];

    beforeAll(async () => {
      premium = threeDayPremium(style, org);
      pages = await renderPremiumPages(premium);
    }, 60_000);

    it('prints every fact whole, with nothing cut off', () => {
      // The footer sits between the pages of a paragraph that flows across them, so it is left out.
      const text = squash(pages.flatMap(page => bodyWords(page).map(w => w.str)).join(''));
      const missing = expectedFacts(premium).filter(fact => !includesInOrder(text, fact));
      expect(missing).toEqual([]);
    });

    it('has a footer that stays inside the band the checks skip', () => {
      for (const page of pages) {
        const created = page.words.filter(w => w.str.startsWith('Created by'));
        expect(created).toHaveLength(1);
        expect(created[0].top).toBeGreaterThanOrEqual(page.height - FOOTER_BAND);
      }
    });

    it('keeps every word inside the page', () => {
      const outside = pages.flatMap((page, i) =>
        page.words
          .filter(
            w =>
              w.x < 0 || w.x + w.width > page.width || w.top < 0 || w.top + w.height > page.height
          )
          .map(w => `page ${i + 1}: "${w.str}"`)
      );
      expect(outside).toEqual([]);
    });

    it('has no blank page', () => {
      const sparse = pages
        .map((page, i) => ({ page: i + 1, words: bodyWords(page).length }))
        .filter(p => p.words === 0);
      expect(sparse).toEqual([]);
    });

    it('never leaves a section heading alone at the bottom of a page', () => {
      const orphans = pages.flatMap((page, i) => {
        const body = bodyWords(page);
        if (body.length === 0) return [];
        const lastTop = Math.max(...body.map(w => w.top));
        const lastLine = body.filter(w => Math.abs(w.top - lastTop) < 3);
        // A sentence that happens to end "the trial." is not a heading; headings have no period.
        if (lastLine.some(w => w.str.trim().endsWith('.'))) return [];
        // The field guide numbers its headings ("§01 Officials").
        const line = squash(lastLine.map(w => w.str).join('')).replace(/^\d{2}/, '');
        return HEADINGS.has(line) ? [`page ${i + 1}: ${line}`] : [];
      });
      expect(orphans).toEqual([]);
    });
  });
});

// MYK9-3125: the poster stacks the show name in large type, so one long word must still fit the column.
describe('poster headline with long words (MYK9-3125)', () => {
  it.each(['AKC', 'UKC', 'ASCA'] as const)(
    'keeps a long show name on the page, org %s',
    async org => {
      const premium = threeDayPremium('poster', org);
      premium.show.name = 'Northwestern Commonwealth Championship Scent Work Trial';
      const pages = await renderPremiumPages(premium);
      const outside = pages.flatMap((page, i) =>
        page.words
          .filter(w => w.x < 0 || w.x + w.width > page.width)
          .map(w => `page ${i + 1}: "${w.str}"`)
      );
      expect(outside).toEqual([]);
      const text = squash(pages.flatMap(p => bodyWords(p).map(w => w.str)).join(''));
      expect(includesInOrder(text, premium.show.name)).toBe(true);
    },
    60_000
  );
});

// A judge's class that is not one of the trial's labels is dropped when the premium prints, which
// would let the layout checks pass on a smaller show than the fixture claims to be.
describe('three-day fixture (MYK9-3125)', () => {
  it('assigns every judge only classes the trial runs, and leaves none out', () => {
    const premium = threeDayPremium('monogram', 'AKC');
    for (const trial of premium.trials) {
      const labels = new Set(
        trial.classes
          .map(c => formatPremiumClassLabel(c))
          .filter(label => !label.startsWith(UNASSIGNED_CLASS_PREFIX))
      );
      const assigned = trial.judges.flatMap(j => j.classes ?? []);
      expect(assigned.filter(label => !labels.has(label))).toEqual([]);
      expect(assigned.some(label => label.endsWith('Novice A'))).toBe(true);
      // And the other way: every class the trial runs has a judge.
      expect([...labels].filter(label => !assigned.includes(label))).toEqual([]);
    }
  });
});

// MYK9-3125: a very full show (many judges, each with most classes) must paginate, not be cut off.
describe.each(STYLES)('premium layout, a very full show, style %s (MYK9-3125)', style => {
  it('prints every judge and class and leaves no word off the page', async () => {
    const premium = threeDayPremium(style, 'AKC');
    for (const trial of premium.trials) {
      const labels = trial.classes
        .map(c => formatPremiumClassLabel(c))
        .filter(label => !label.startsWith(UNASSIGNED_CLASS_PREFIX));
      const extra = Array.from({ length: 14 }, (_, k) => ({
        name: `Fullshow Judge${k} Trial${trial.eventNumber}`,
        residence: 'Springfield, KS',
        // All but one class, so each judge prints a classes line rather than collapsing to "all".
        classes: labels.filter((_, i) => i !== k % labels.length),
      }));
      trial.judges = [...trial.judges, ...extra];
    }
    const pages = await renderPremiumPages(premium);
    const outside = pages.flatMap((page, i) =>
      page.words
        .filter(w => w.x < 0 || w.x + w.width > page.width || w.top + w.height > page.height)
        .map(w => `page ${i + 1}: "${w.str}"`)
    );
    expect(outside).toEqual([]);
    const text = squash(pages.flatMap(p => bodyWords(p).map(w => w.str)).join(''));
    const missing = expectedFacts(premium).filter(fact => !includesInOrder(text, fact));
    expect(missing).toEqual([]);
  }, 90_000);
});

// MYK9-3128: the venue editor allows 4,000 characters of directions and 20 contacts per list; all of it must print.
describe.each(STYLES)('premium layout at the venue limits, style %s (MYK9-3128)', style => {
  it('prints the longest venue info whole, over as many pages as it needs', async () => {
    const premium = threeDayPremium(style, 'AKC');
    const contacts = (label: string) =>
      Array.from({ length: 20 }, (_, i) => ({
        name: `${label} Number${i + 1}`,
        address: `${200 + i} Venue Road, Springfield, KS 66000`,
        phone: `555-03${String(i).padStart(2, '0')}`,
      }));
    const directions = Array.from({ length: 580 }, (_, i) => `go${i}x`).join(' ');
    expect(directions.length).toBeGreaterThan(3500);
    expect(directions.length).toBeLessThanOrEqual(4000);
    premium.supplemental.venueInfo = {
      emergencyLine: 'Example Emergency Line 555-0199',
      hospitals: contacts('Hospital'),
      campgrounds: contacts('Campground'),
      restaurants: contacts('Restaurant'),
      directions,
    };
    const pages = await renderPremiumPages(premium);
    const text = squash(pages.flatMap(page => bodyWords(page).map(w => w.str)).join(''));
    const info = premium.supplemental.venueInfo;
    const facts = [
      ...info.hospitals.flatMap(h => [h.name, h.address, h.phone]),
      ...info.campgrounds.flatMap(c => [c.name, c.address, c.phone]),
      ...(info.restaurants ?? []).flatMap(r => [r.name, r.address, r.phone]),
    ];
    expect(facts.filter(fact => !includesInOrder(text, fact))).toEqual([]);
    // The gazette sets columns side by side, so its lines of directions are read out of order; check every word is there.
    const printed = new Set([...text.matchAll(/go(\d+)x/g)].map(m => Number(m[1])));
    const lost = Array.from({ length: 580 }, (_, n) => n).filter(n => !printed.has(n));
    expect(lost).toEqual([]);
  }, 90_000);
});

// MYK9-3485: a live show always carries a waitlist line, and a gridded trial has no class list beside it. The
// real renderer throws on a bare '' child, which the DOM mock ignores.
describe.each(STYLES)(
  'premium with a judge grid and a waitlist line, style %s (MYK9-3485)',
  style => {
    it('renders, with each grid row under its trial', async () => {
      const premium = threeDayPremium(style, 'AKC');
      premium.show.allowWaitlist = false;
      const pages = await renderPremiumPages(premium);
      const text = squash(pages.flatMap(page => bodyWords(page).map(w => w.str)).join(''));
      expect(text).toContain(squash('No waitlist is offered.'));
      // A grid row reads level then judges, so this is only there when the rows print.
      for (const row of ['Novice A Blake Judgetwo', 'Novice B Blake Judgetwo']) {
        expect(includesInOrder(text, row)).toBe(true);
      }
    }, 90_000);
  }
);
