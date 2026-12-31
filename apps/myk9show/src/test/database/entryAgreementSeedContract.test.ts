import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getRegistry, listRegistries } from '@/features/registries';

// MYK9-3827: the online entry step reads the agreement from organization_agreements and blocks
// when there is no row. Every registry a show can be created for therefore needs a seed. Each one
// names its seeding migration here: nothing searches across SQL, where a registry id in some other
// statement could stand in for a missing row.
const migrationsDir = resolve(__dirname, '../../../../../supabase/migrations');
const read = (file: string) => readFileSync(resolve(migrationsDir, file), 'utf8');

const SEEDS = {
  AKC: '122_organization_agreements.sql',
  UKC: '20261230212900_myk9_3827_ukc_asca_entry_agreements.sql',
  ASCA: '20261230212900_myk9_3827_ukc_asca_entry_agreements.sql',
} as const;

describe('entry agreement seeds', () => {
  it('names a seed for every registry a show can be created for', () => {
    expect([...listRegistries()].sort()).toEqual(Object.keys(SEEDS).sort());
  });

  it('seeds the AKC row', () => {
    expect(read(SEEDS.AKC)).toMatch(
      /INSERT INTO organization_agreements \(organization, agreement_text\) VALUES \(\s*'AKC',/
    );
  });

  it.each(['UKC', 'ASCA'] as const)('seeds the %s wording the printed blank carries', id => {
    expect(read(SEEDS[id])).toContain(
      `('${id}', $agreement$${getRegistry(id).exhibitorAgreement}$agreement$)`
    );
  });
});
