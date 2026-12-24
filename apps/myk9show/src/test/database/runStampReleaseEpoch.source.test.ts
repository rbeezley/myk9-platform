import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = resolve(
  __dirname,
  '../../../../../supabase/migrations/20261224074500_myk9_3440_timestamp_release.sql'
);

describe('MYK9-3440: devices that already synced re-pull the masked rows', () => {
  it('advances the results privacy epoch', () => {
    // Replica sync is incremental on updated_at; the epoch is one of its inputs, so without
    // this an unchanged entry keeps its old values on the device.
    expect(readFileSync(MIGRATION, 'utf8')).toMatch(
      /^UPDATE private\.results_privacy_epoch SET updated_at = now\(\);$/m
    );
  });
});
