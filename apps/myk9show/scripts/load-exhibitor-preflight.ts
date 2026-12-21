#!/usr/bin/env tsx
/**
 * After the load reseed: refuse a fixture where a load dog is not owned by its own load exhibitor
 * account (MYK9-3335). The seed falls back to the one demo exhibitor when an account is missing, so
 * this fails the dispatch before 16 shards are allocated instead of running on the old one-account
 * shape. Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import {
  assertLoadExhibitorsProvisioned,
  resolveLoadExhibitorPassword,
  signInLoadExhibitor,
} from '../src/test/load/loadExhibitors';

/** A wrong secret would otherwise surface only after the reseed and the runners are allocated. */
async function assertPasswordWorks(): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  await signInLoadExhibitor(url, anonKey, 1, resolveLoadExhibitorPassword(process.env));
}

assertLoadExhibitorsProvisioned()
  .then(assertPasswordWorks)
  .then(() => console.log('Every load dog belongs to its own load exhibitor account.'))
  .catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
