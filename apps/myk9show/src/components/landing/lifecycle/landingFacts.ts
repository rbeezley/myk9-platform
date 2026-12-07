// Copy for the landing page's trust bar, pricing section and FAQ (MYK9-1894, Phase 3).
// Every sentence has a KEEP row in docs/qa/landing-lifecycle-evidence.md ("Trust bar, pricing
// and FAQ"). BANNED_COPY is enforced in landingFacts.test.ts and on the rendered page.
//
// INTENT: the service fee is never named as a rate or amount here, and the page never says
// check or cash entries carry no fee (owner, 2026-12-04, MYK9-2765). The exact rate lives on
// /fees and at checkout, which this page links to.

type TrustItem = { lead: string; text: string };

// INTENT: no testimonials, club names or logos (owner, 2026-11-12). The club count is the
// owner's own licence-key count, recounted from a fresh export before it ships; under 200 it
// becomes "About 200 clubs".
export const TRUST_ITEMS: readonly TrustItem[] = [
  { lead: 'Since 2013', text: 'RyKris has built scent-sport software.' },
  { lead: 'More than 200 clubs', text: 'run their trials on mySWT and myNWT.' },
  { lead: 'AKC, UKC and ASCA', text: 'Scent Work, Nosework and Scent Detection.' },
  {
    lead: 'No internet needed at the ring',
    text: 'Scores are saved on the device and send themselves later.',
  },
];

// The owner's confirmed wording (2026-12-04).
export const PRICING_LEDE =
  'Free for clubs, and the club keeps the full entry fee. Exhibitors pay a small service fee when they enter online. It covers card processing and keeps myK9Show running.';

type PricingCard = { who: string; price: string; points: readonly string[] };

export const PRICING_CARDS: readonly PricingCard[] = [
  {
    who: 'For clubs',
    price: 'Free',
    points: [
      'No subscription and no charge per entry.',
      'Entry fees paid online are paid out to the club in full.',
    ],
  },
  {
    who: 'For exhibitors',
    price: 'A small service fee',
    points: [
      'Shown before you pay, never added later.',
      'Enter and pay in one step, with no forms to mail.',
      'An account is free.',
    ],
  },
];

export const FEES_LINK = { to: '/fees', label: 'How our fees work' } as const;

type FaqItem = { q: string; a: readonly string[] };

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    q: 'Does it work with no internet?',
    a: [
      'Scoring at the ring does. Once a show is saved on the judge’s device, scores are kept on that device and send themselves when the internet comes back.',
      'Entering a show, paying by card and signing in need a connection.',
    ],
  },
  {
    q: 'Which registries and sports?',
    a: [
      'This first release is for scent work: AKC Scent Work, UKC Nosework and ASCA Scent Detection.',
      // INTENT: the owner's plan, stated as a plan (2026-11-16). Not a claim about what the app does.
      'Other sports are planned for 2027, among them FAST CAT, obedience, agility and conformation.',
    ],
  },
  {
    q: 'What does it cost?',
    a: [
      'Nothing for the club. Exhibitors pay a small service fee when they enter online, shown before they pay.',
    ],
  },
  {
    q: 'How do results get to the registry?',
    a: [
      // INTENT: says the file is built, not that AKC has received it. Delivery to AKC is not yet
      // confirmed (owner, 2026-11-16); restore the stronger line once it is.
      'For AKC, myK9Show builds the results file in AKC’s format. You can send it to AKC from the app or download it and send it yourself.',
      'For UKC and ASCA it prepares the reports, and you send them the way each registry asks. Anything a registry wants by post is still yours to mail.',
    ],
  },
  {
    q: 'What does switching involve?',
    a: [
      'Create a free account, add your club on this page, and start a draft show straight away. We approve new clubs, usually within a day. To take card payments, the club connects a bank account first.',
      'There is no import from another program, so your first show is set up by hand and mail-in entries are keyed in by you. After that, a new show can start as a copy of an earlier one.',
    ],
  },
  {
    q: 'Can we try it before a real show?',
    a: [
      'Yes. Choose “I’m running a show” above, and the Show day step has a practice scoresheet that works with no account.',
      'An account and a club are free and no card is asked for, so you can build a draft show and look around. A draft is not public.',
    ],
  },
];
