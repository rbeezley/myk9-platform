#!/usr/bin/env tsx
/**
 * After the load reseed: refuse a fixture where a load dog is not owned by its own load exhibitor
 * account (MYK9-3335). The seed falls back to the one demo exhibitor when an account is missing, so
 * this fails the dispatch before 16 shards are allocated instead of running on the old one-account
 * shape. Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { assertLoadExhibitorsProvisioned } from '../src/test/load/loadExhibitors';

assertLoadExhibitorsProvisioned()
  .then(() => console.log('Every load dog belongs to its own load exhibitor account.'))
  .catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
