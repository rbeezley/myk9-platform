import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../../../..');
const migration = readFileSync(
  resolve(repoRoot, 'supabase/migrations/20260817160000_show_email_delivery_history.sql'),
  'utf8'
);
const recipientFilterMigration = readFileSync(
  resolve(
    repoRoot,
    'supabase/migrations/20261126210900_myk9_2403_email_history_recipient_filter.sql'
  ),
  'utf8'
);
const judgeRecordMigration = readFileSync(
  resolve(
    repoRoot,
    'supabase/migrations/20261129021900_myk9_1977_judge_record_in_delivery_history.sql'
  ),
  'utf8'
);
const behavioralSql = readFileSync(
  resolve(repoRoot, 'supabase/tests/show_email_delivery_history_test.sql'),
  'utf8'
);

describe('MYK9-180 email delivery history migration contract', () => {
  it('adds a nullable canonical scope and a supporting descending cursor index', () => {
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS show_id uuid');
    expect(migration).toContain('ALTER COLUMN recipient_email DROP NOT NULL');
    expect(migration).toContain('email_log (show_id, created_at DESC, id DESC)');
  });

  it('backfills only deterministic show-owned sources and preserves orphan invisibility', () => {
    expect(migration).toContain(
      "log.email_type IN ('registration_confirmation', 'entry_decision')"
    );
    expect(migration).toContain("log.email_type = 'show_lifecycle_email'");
    expect(migration).toContain("log.email_type = 'waitlist_notification'");
    expect(migration).toContain("'heritage_confirmation'");
    expect(migration).toContain('NOT EXISTS');
    expect(migration).toContain('source_kind IS NOT NULL');
  });

  it('bounds and authorizes the RPC while rejecting malformed cursors', () => {
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain("SET search_path = ''");
    expect(migration).toContain('p_limit < 1 OR p_limit > 100');
    expect(migration).toContain('(p_before_created_at IS NULL) <> (p_before_id IS NULL)');
    expect(migration).toContain(
      '(history.created_at, history.id) < (p_before_created_at, p_before_id)'
    );
    expect(migration).toContain('ORDER BY history.created_at DESC, history.id DESC');
    expect(migration).toContain('public.can_manage_show_lifecycle_email(p_show_id)');
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.get_show_email_delivery_history');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.get_show_email_delivery_history');
    expect(migration).toContain('TO authenticated');
    expect(migration).toContain('FROM PUBLIC, anon');
  });

  it('normalizes unknown provider statuses to unavailable and never exposes raw errors', () => {
    expect(migration).toContain("ELSE 'unavailable'");
    expect(migration).toContain("'The email could not be sent.'");
    expect(migration).not.toContain('log.error_message AS failure_summary');
  });

  it('uses the lifecycle fallback only for failed pre-log attempts', () => {
    expect(migration).toContain("AND lower(attempt.status) = 'failed'");
  });

  it('qualifies return-column names inside the PL/pgSQL query', () => {
    expect(migration).toContain(
      'SELECT * FROM email_rows WHERE email_rows.source_kind IS NOT NULL'
    );
  });

  it('keeps each auth.users behavioral fixture aligned with all timestamp columns', () => {
    expect(
      behavioralSql.match(/now\(\), now\(\), now\(\), '\{\}', '\{\}', false, false, false/g)
    ).toHaveLength(3);
  });

  it('seeds people before auth users so the signup trigger adopts the fixtures', () => {
    const peopleInsert = behavioralSql.indexOf('INSERT INTO public.people');
    const authInsert = behavioralSql.indexOf('INSERT INTO auth.users');

    expect(peopleInsert).toBeGreaterThan(-1);
    expect(peopleInsert).toBeLessThan(authInsert);
    expect(behavioralSql.slice(peopleInsert, authInsert).match(/NULL/g)).toHaveLength(3);
  });

  it('uses the lifecycle step created by the show insert trigger', () => {
    expect(behavioralSql).not.toContain('INSERT INTO public.show_lifecycle_email_steps');
    expect(behavioralSql).toContain('SELECT id\n    FROM public.show_lifecycle_email_steps');
  });

  it('assigns the manager the supported show-scoped secretary role', () => {
    expect(behavioralSql).toContain("('secretary', 'MYK9-180 fixture', true)");
    expect(behavioralSql).toContain("WHERE role.name = 'secretary'");
  });

  it('covers stable pagination, registration and lifecycle rows, and malformed references', () => {
    expect(behavioralSql).toContain('FAIL same-timestamp first page');
    expect(behavioralSql).toContain('FAIL same-timestamp cursor page');
    expect(behavioralSql).toContain('FAIL registration history missing');
    expect(behavioralSql).toContain('FAIL lifecycle failure history missing');
    expect(behavioralSql).toContain('FAIL orphan or malformed reference leaked');
    expect(behavioralSql).toContain('FAIL non-failed lifecycle fallback leaked');
  });
});

describe('MYK9-2403 recipient filter migration contract', () => {
  const sig = 'public.get_show_email_delivery_history(uuid, integer, timestamptz, uuid, text)';

  it('replaces the four-argument function and keeps the gate ahead of the filter', () => {
    expect(recipientFilterMigration).toContain(
      'DROP FUNCTION IF EXISTS public.get_show_email_delivery_history(uuid, integer, timestamptz, uuid);'
    );
    expect(recipientFilterMigration).toContain('p_recipient_email text DEFAULT NULL');
    expect(recipientFilterMigration).toContain('STABLE');
    expect(recipientFilterMigration.indexOf('can_manage_show_lifecycle_email')).toBeLessThan(
      recipientFilterMigration.indexOf('lower(btrim(history.recipient_email))')
    );
  });

  it('restates the grants for the new signature: authenticated only', () => {
    expect(recipientFilterMigration).toContain(
      `REVOKE ALL ON FUNCTION ${sig}\n  FROM PUBLIC, anon;`
    );
    expect(recipientFilterMigration).toContain(
      `GRANT EXECUTE ON FUNCTION ${sig}\n  TO authenticated;`
    );
    expect(behavioralSql).toContain(
      "get_show_email_delivery_history(uuid,integer,timestamptz,uuid,text)'"
    );
  });

  describe('MYK9-1977 judge_record in the delivery history', () => {
    it('allowlists judge_record in the label, the type list and the show gate, and restates the authenticated-only grant', () => {
      expect(judgeRecordMigration).toContain("WHEN 'judge_record' THEN 'judge_record'");
      expect(judgeRecordMigration).toContain(
        "'registry_deadline_reminder',\n        'judge_record'\n"
      );
      expect(judgeRecordMigration).toContain("WHEN 'judge_record' THEN true");
      expect(judgeRecordMigration).toContain(
        'CREATE OR REPLACE FUNCTION public.get_show_email_delivery_history'
      );
      expect(judgeRecordMigration).toContain(`REVOKE ALL ON FUNCTION ${sig}\n  FROM PUBLIC, anon;`);
      expect(judgeRecordMigration).toContain(
        `GRANT EXECUTE ON FUNCTION ${sig}\n  TO authenticated;`
      );
      expect(judgeRecordMigration).not.toMatch(/GRANT[^;]*\bTO\s+(anon|PUBLIC)\b/);
    });
  });
});
