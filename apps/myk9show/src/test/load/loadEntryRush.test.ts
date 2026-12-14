import { describe, expect, it } from 'vitest';
import {
  RUSH_CLEANUP_STATEMENTS,
  RUSH_COUNT_LABELS,
  RUSH_COUNT_SQL,
  RUSH_MAX_EXHIBITORS,
  RUSH_STEPS,
  isRushEmail,
  parseRushCounts,
  planRushExhibitor,
  planRushFixture,
  rushDogCount,
  rushDogId,
  rushDogTotal,
  rushEmail,
  rushLeftovers,
  rushRetries,
} from './loadEntryRush';

describe('entry rush fixture plan', () => {
  it('covers the largest step', () => {
    expect(Math.max(...RUSH_STEPS)).toBe(RUSH_MAX_EXHIBITORS);
  });

  it('keeps about 70 percent of exhibitors at one or two dogs and 30 percent at three, at every step', () => {
    for (const step of RUSH_STEPS) {
      const plan = planRushFixture(step);
      const large = plan.filter(entry => entry.dogs.length === 3).length;
      expect(large / step).toBeCloseTo(0.3, 5);
      expect(plan.every(entry => entry.dogs.length >= 1 && entry.dogs.length <= 3)).toBe(true);
    }
  });

  it('has about 10 percent of exhibitors retry mid-flow', () => {
    const retries = planRushFixture(400).filter(entry => entry.retries).length;
    expect(retries).toBe(40);
    expect(rushRetries(5)).toBe(true);
    expect(rushRetries(4)).toBe(false);
  });

  it('gives every exhibitor and dog a distinct deterministic identity', () => {
    const plan = planRushFixture(RUSH_MAX_EXHIBITORS);
    expect(new Set(plan.map(entry => entry.email)).size).toBe(RUSH_MAX_EXHIBITORS);
    const dogIds = plan.flatMap(entry => entry.dogs.map(dog => dog.id));
    expect(new Set(dogIds).size).toBe(dogIds.length);
    expect(rushDogTotal(RUSH_MAX_EXHIBITORS)).toBe(dogIds.length);
    expect(rushEmail(7)).toBe('rush-exhibitor-007@myk9t.com');
    expect(rushDogId(7, 2)).toBe('a1090000-0000-0000-0034-000000000072');
    expect(planRushExhibitor(400).dogs[0]?.id).toBe('a1090000-0000-0000-0034-000000004001');
    expect(rushDogCount(1)).toBe(1);
  });

  it('keeps every dog id inside the range cleanup deletes', () => {
    for (const entry of planRushFixture(RUSH_MAX_EXHIBITORS)) {
      for (const dog of entry.dogs) {
        expect(dog.id >= 'a1090000-0000-0000-0034-000000000000').toBe(true);
        expect(dog.id < 'a1090000-0000-0000-0035-000000000000').toBe(true);
      }
    }
  });

  it('rejects out-of-range requests', () => {
    expect(() => rushEmail(0)).toThrow(RangeError);
    expect(() => rushEmail(401)).toThrow(RangeError);
    expect(() => planRushFixture(0)).toThrow(RangeError);
    expect(() => planRushFixture(401)).toThrow(RangeError);
    expect(() => rushDogId(1, 4)).toThrow(RangeError);
  });
});

describe('entry rush account matching', () => {
  it('matches only fixture addresses', () => {
    expect(isRushEmail('rush-exhibitor-001@myk9t.com')).toBe(true);
    expect(isRushEmail('RUSH-EXHIBITOR-400@MYK9T.COM')).toBe(true);
    expect(isRushEmail('exhibitor@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-1@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-001@example.com')).toBe(false);
    expect(isRushEmail(undefined)).toBe(false);
  });
});

describe('entry rush cleanup', () => {
  it('scopes every delete to the rush show, club, dog range or email pattern', () => {
    for (const statement of RUSH_CLEANUP_STATEMENTS) {
      expect(statement).toMatch(
        /a1090000-0000-0000-003[0-4]|rush-exhibitor-%@myk9t\.com|cart_fulfillments WHERE show_id/
      );
      expect(statement).toMatch(/^DELETE FROM /);
    }
  });

  it('removes money history before the show it points at', () => {
    const joined = RUSH_CLEANUP_STATEMENTS.join('\n');
    expect(joined.indexOf('public.show_payments')).toBeLessThan(joined.indexOf('public.shows'));
    expect(joined.indexOf('public.stripe_orders')).toBeLessThan(joined.indexOf('public.shows'));
    expect(joined.indexOf('public.cart_fulfillment_lines')).toBeLessThan(
      joined.indexOf('public.cart_fulfillments WHERE')
    );
  });

  it('counts every label the parser expects, in order', () => {
    expect((RUSH_COUNT_SQL.match(/\(SELECT count\(\*\)/g) ?? []).length).toBe(
      RUSH_COUNT_LABELS.length
    );
  });

  it('parses a clean count row and reports no leftovers', () => {
    const counts = parseRushCounts('0|0|0|0|0|0|0|0|0|0|0');
    expect(rushLeftovers(counts)).toEqual([]);
  });

  it('names what is left behind', () => {
    const counts = parseRushCounts('0|2|0|0|0|0|0|0|5|0|1');
    expect(rushLeftovers(counts)).toEqual([
      'show_payments: 2 left',
      'dogs: 5 left',
      'auth_users: 1 left',
    ]);
  });

  it('refuses unreadable count output', () => {
    expect(() => parseRushCounts('')).toThrow(/expected 11/);
    expect(() => parseRushCounts('0|0|0|0|0|0|0|0|0|0|x')).toThrow(/unreadable/);
  });
});
