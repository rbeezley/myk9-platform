import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getRegistry, listRegistries } from '@/features/registries';

// MYK9-3827: the online entry step reads the agreement from organization_agreements and blocks
// when there is no row. Every registry a show can be created for therefore needs a seed, and the
// seeded words must be the ones the printed entry blank carries.
const migrationsDir = resolve(__dirname, '../../../../../supabase/migrations');
const sql = readdirSync(migrationsDir)
  .filter(file => file.endsWith('.sql'))
  .map(file => readFileSync(resolve(migrationsDir, file), 'utf8'))
  .join('\n');

describe('entry agreement seeds', () => {
  it('seeds a row for every registry a show can be created for', () => {
    for (const id of listRegistries()) {
      expect(sql, id).toMatch(
        new RegExp(`organization_agreements[\\s\\S]{0,200}?VALUES[\\s\\S]*?\\(\\s*'${id}',`)
      );
    }
  });

  it.each(['UKC', 'ASCA'] as const)('seeds the %s wording the printed blank carries', id => {
    expect(sql).toContain(`('${id}', $agreement$${getRegistry(id).exhibitorAgreement}$agreement$)`);
  });
});
