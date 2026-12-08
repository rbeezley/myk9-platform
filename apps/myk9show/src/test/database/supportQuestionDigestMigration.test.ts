import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2398. Source assertions for the properties with no other home: the miss table holds no
 * personal data and no client role can touch it, and the cron is gated on the Vault secret.
 */
const sql = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20261208023100_myk9_2398_unanswered_question_digest.sql'
  ),
  'utf8'
);
const statements = sql
  .split('\n')
  .filter(line => !line.trimStart().startsWith('--'))
  .join('\n');
const tableBody = /create table public\.askq_unanswered_questions \(([\s\S]*?)\n\);/.exec(
  statements
)![1]!;

describe('askq_unanswered_questions', () => {
  it('stores question text and route only: no user, person, show or ticket column', () => {
    const columns = tableBody
      .split('\n')
      .map(line => line.trim().split(/\s+/)[0])
      .filter(Boolean);
    expect(columns).toEqual(['id', 'question', 'route', 'created_at']);
  });

  it('keeps anon and authenticated out, explicitly', () => {
    expect(statements).toMatch(
      /revoke all on public\.askq_unanswered_questions from public, anon, authenticated/
    );
    expect(statements).toMatch(
      /grant select, insert, delete on public\.askq_unanswered_questions to service_role/
    );
    expect(statements).toMatch(
      /alter table public\.askq_unanswered_questions force row level security/
    );
    expect(statements).toMatch(/create policy askq_unanswered_questions_deny_all/);
  });
});

describe('support_tickets tag', () => {
  it('allows only a bank-shaped id or new, and keeps tag and stamp together', () => {
    expect(statements).toMatch(
      /question_tag = 'new' or question_tag ~ '\^\[A-Z\]\{1,3\}-\[0-9\]\{2,3\}\$'/
    );
    expect(statements).toMatch(/\(question_tag is null\) = \(question_tagged_at is null\)/);
  });
});

describe('weekly cron', () => {
  it('fires Mondays at both UTC hours that can be 8 AM Central, only once the secret exists', () => {
    expect(statements).toMatch(/'0 13,14 \* \* 1'/);
    expect(statements).toMatch(/name = 'packet_cron_secret'/);
    expect(statements).toMatch(
      /revoke all on function public\.request_support_question_digest\(text, text\)\s+from public, anon, authenticated/
    );
  });
});
