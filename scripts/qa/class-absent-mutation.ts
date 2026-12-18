import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Same guard as run-behavioral-sql-tests.sh: any loopback port, no query string.
const local = process.env.MYK9_BEHAVIORAL_SQL_DATABASE_URL ?? '';
const loopback =
  /^postgresql:\/\/postgres:postgres@(?:127\.0\.0\.1|localhost):(\d{1,5})\/postgres$/.exec(local);
if (!loopback || Number(loopback[1]) < 1 || Number(loopback[1]) > 65535) {
  throw new Error('Mutation proof requires a disposable loopback SQL URL.');
}
const file = resolve(
  import.meta.dirname,
  '../../supabase/tests/class_lifecycle_absent_parity_test.sql'
);
const args = [local, '-X', '-v', 'ON_ERROR_STOP=1'];
// Green baseline against the installed, fully migrated schema first.
execFileSync('psql', [...args, '-f', file], { stdio: 'inherit' });
// Each mutation drops lifecycle `absent` from one server copy of the expected-set rule. Since
// MYK9-2631 the TV board reads the running line from private.run_order_line_state, so that helper
// is mutated in its place; the behavioral test still reaches it through the public RPC.
const DROP_ABSENT_FROM_LIST: [string, string] = ["'not_accepted', 'absent'", "'not_accepted'"];
const mutations: [signature: string, from: string, to: string][] = [
  ['public.refresh_class_scoring_state(uuid)', ...DROP_ABSENT_FROM_LIST],
  ['public.handle_entry_scoring_state_change()', ...DROP_ABSENT_FROM_LIST],
  ['public.tv_class_entry_counts(uuid,uuid[])', ...DROP_ABSENT_FROM_LIST],
  [
    'private.run_order_line_state(text,text,text,boolean,boolean,boolean)',
    "when v_lifecycle = 'absent' or v_result = 'absent' then null",
    "when v_result = 'absent' then null",
  ],
];
const sqlLiteral = (text: string) => `'${text.replaceAll("'", "''")}'`;
for (const [signature, from, to] of mutations) {
  // Mutation and behavioral test share one session/transaction. Failure closes
  // the connection and rolls back the changed definition; success is a failure
  // of the proof and the test's ROLLBACK still restores it. No shared DB allowed.
  const input = `BEGIN;
DO $mutation$
DECLARE original text; changed text; installed text;
BEGIN
  SELECT pg_get_functiondef('${signature}'::regprocedure) INTO original;
  changed := replace(original, ${sqlLiteral(from)}, ${sqlLiteral(to)});
  IF changed = original THEN RAISE EXCEPTION 'mutation did not change ${signature}'; END IF;
  EXECUTE changed;
  SELECT pg_get_functiondef('${signature}'::regprocedure) INTO installed;
  IF installed <> changed THEN RAISE EXCEPTION 'mutation definition did not install'; END IF;
  RAISE NOTICE 'MUTATION_INSTALLED ${signature}';
END $mutation$;
\\i '${file.replaceAll("'", "''")}'
ROLLBACK;
`;
  const result = spawnSync('psql', args, { input, encoding: 'utf8' });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  if (
    result.error ||
    result.status === 0 ||
    !output.includes(`MUTATION_INSTALLED ${signature}`) ||
    !/ERROR:.*MYK9-356/.test(output)
  ) {
    throw new Error(`Mutation proof inconclusive for ${signature}: ${output.slice(-4000)}`);
  }
  console.log(`Expected behavioral failure after installed mutation: ${signature}`);
  execFileSync('psql', [...args, '-f', file], { stdio: 'inherit' });
}
