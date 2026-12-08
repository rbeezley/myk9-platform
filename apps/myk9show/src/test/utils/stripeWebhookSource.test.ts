import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STRIPE_WEBHOOK_EVENT_PATH_MODULES } from './stripeWebhookSource';

const WEBHOOK_DIR = resolve(__dirname, '../../../supabase/functions/stripe-webhook');

describe('stripe-webhook source-pinned text (MYK9-2423)', () => {
  it('covers every module that runs on the boot state, so a moved handler stays pinned', () => {
    const onBootState = readdirSync(WEBHOOK_DIR).filter(
      file =>
        file.endsWith('.ts') &&
        !file.endsWith('.test.ts') &&
        readFileSync(resolve(WEBHOOK_DIR, file), 'utf8').includes("from './webhookContext.ts'")
    );
    expect(onBootState.length).toBeGreaterThan(0);
    for (const file of onBootState) {
      expect(STRIPE_WEBHOOK_EVENT_PATH_MODULES, file).toContain(file);
    }
  });
});
