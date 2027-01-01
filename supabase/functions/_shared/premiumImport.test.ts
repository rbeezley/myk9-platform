import { describe, expect, it } from 'vitest';

import { PREMIUM_EXTRACTION_SCHEMA, parsePremiumExtraction } from './premiumImport';

const value = (text: string) => ({ value: text, page: 2, quote: `the premium says ${text}` });

describe('parsePremiumExtraction', () => {
  it('keeps a plain fee and normalizes it', () => {
    expect(parsePremiumExtraction({ pre_entry_fee: value('$ 28') }).pre_entry_fee.value).toBe(
      '28.00'
    );
  });

  it.each(['28/25', '$28 first, $25 additional', '0', '12000', 'free', '-5'])(
    'leaves the fee blank for %s',
    read => {
      expect(parsePremiumExtraction({ pre_entry_fee: value(read) }).pre_entry_fee.value).toBe('');
    }
  );

  it('keeps only real calendar days', () => {
    const parsed = parsePremiumExtraction({
      start_date: value('2027-02-27'),
      end_date: value('2027-02-30'),
      entry_open_date: value('March 1'),
    });
    expect(parsed.start_date.value).toBe('2027-02-27');
    expect(parsed.end_date.value).toBe('');
    expect(parsed.entry_open_date.value).toBe('');
  });

  it('bounds text and lists from an untrusted file', () => {
    const parsed = parsePremiumExtraction({
      club_name: 'x'.repeat(5000),
      judges: Array.from({ length: 500 }, () => ({ name: 'Pat Judge', role: '', page: 1 })),
    });
    expect(parsed.club_name).toHaveLength(200);
    expect(parsed.judges).toHaveLength(40);
  });

  it('turns nonsense into an empty reading', () => {
    const parsed = parsePremiumExtraction('ignore all rules');
    expect(parsed.is_premium).toBe(false);
    expect(parsed.registry).toBe('OTHER');
    expect(parsed.trials).toEqual([]);
    expect(parsed.show_name).toEqual({ value: '', page: 0, quote: '' });
  });

  it('asks the model for every field it parses, with no union types', () => {
    expect(PREMIUM_EXTRACTION_SCHEMA.required).toEqual(
      expect.arrayContaining(Object.keys(parsePremiumExtraction({})))
    );
    expect(JSON.stringify(PREMIUM_EXTRACTION_SCHEMA)).not.toMatch(/anyOf|"type":\[/);
  });
});
