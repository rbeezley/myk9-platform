import { describe, expect, it } from 'vitest';
import { FAQ_ITEMS, FEES_LINK, PRICING_CARDS, PRICING_LEDE, TRUST_ITEMS } from '../landingFacts';
import { BANNED_COPY } from '../lifecycleStories';

const ALL_COPY = [
  ...TRUST_ITEMS.flatMap(item => [item.lead, item.text]),
  PRICING_LEDE,
  ...PRICING_CARDS.flatMap(card => [card.who, card.price, ...card.points]),
  FEES_LINK.label,
  ...FAQ_ITEMS.flatMap(item => [item.q, ...item.a]),
];

describe('landing trust bar, pricing and FAQ copy', () => {
  it('contains no banned copy', () => {
    for (const text of ALL_COPY) for (const re of BANNED_COPY) expect(text).not.toMatch(re);
  });

  // Owner, 2026-12-04 (MYK9-2765): no rate or amount in public, and no hint that paper entries
  // skip the fee. The exact rate is on /fees and at checkout.
  it('never names the service fee as a rate or amount, and never mentions check or cash', () => {
    for (const text of ALL_COPY) {
      expect(text, text).not.toMatch(/%|\$\s*\d/);
      expect(text, text).not.toMatch(/\b(check|cash)\b/i);
    }
  });

  it('uses the owner-approved fee wording', () => {
    expect(PRICING_LEDE).toBe(
      'Free for clubs, and the club keeps the full entry fee. Exhibitors pay a small service fee when they enter online. It covers card processing and keeps myK9Show running.'
    );
    const exhibitor = PRICING_CARDS.find(card => card.who === 'For exhibitors');
    expect(exhibitor).toEqual({
      who: 'For exhibitors',
      price: 'A small service fee',
      points: [
        'Shown before you pay, never added later.',
        'Enter and pay in one step, with no forms to mail.',
        'An account is free.',
      ],
    });
    expect(FAQ_ITEMS.find(item => item.q === 'What does it cost?')?.a).toEqual([
      'Nothing for the club. Exhibitors pay a small service fee when they enter online, shown before they pay.',
    ]);
  });

  it('carries four trust facts and the six agreed questions, none repeated', () => {
    expect(TRUST_ITEMS).toHaveLength(4);
    expect(FAQ_ITEMS.map(item => item.q)).toEqual([
      'Does it work with no internet?',
      'Which registries and sports?',
      'What does it cost?',
      'How do results get to the registry?',
      'What does switching involve?',
      'Can we try it before a real show?',
    ]);
    expect(new Set(ALL_COPY.filter(Boolean)).size).toBe(ALL_COPY.filter(Boolean).length);
    for (const item of FAQ_ITEMS) expect(item.a.length, item.q).toBeGreaterThan(0);
  });

  it('sends readers to the one fee explanation, not a second copy of it', () => {
    expect(FEES_LINK.to).toBe('/fees');
  });
});
