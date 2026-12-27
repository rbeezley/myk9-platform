/**
 * MYK9-3504: the production database password is a secret of GitHub environments whose
 * deployment branches are `main` only, not a repository secret. A job that asks for it
 * without naming one of those environments gets an empty string.
 *
 * The branch rule itself is a GitHub setting this test cannot read. What it pins is the
 * workflow side: every job that uses the password names an environment that carries it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(import.meta.dirname, '../../.github/workflows');
const SECRET = /secrets\.SUPABASE_DB_PASSWORD|toJSON\(secrets\)|secrets: inherit/;

// `production-database` has no reviewers, so scheduled exports never wait for a person.
const UNREVIEWED = 'environment:\n      name: production-database\n      deployment: false\n';
// The load runs' own approval gate. A job can name only one environment.
const REVIEWED = 'environment: load-rehearsal\n';
const REVIEWED_JOBS = [
  'entry-rush-rehearsal.yml:prepare',
  'load-probe.yml:probe',
  'load-rehearsal.yml:prepare',
];

function passwordJobs() {
  const jobs: { name: string; body: string }[] = [];
  for (const file of readdirSync(DIR).filter(name => /\.ya?ml$/.test(name))) {
    // Comments may name the secret; only live lines count.
    const text = readFileSync(join(DIR, file), 'utf8').replace(/^\s*#.*\n/gm, '');
    const [head = '', body = ''] = text.split(/^jobs:\n/m);
    // A workflow-level env would hand the secret to jobs that name no environment.
    expect(head, `${file} workflow-level env`).not.toMatch(SECRET);
    for (const job of body.split(/^(?=  [\w-]+:\n)/m)) {
      if (!SECRET.test(job)) continue;
      jobs.push({ name: `${file}:${job.match(/^  ([\w-]+):/)?.[1]}`, body: job });
    }
  }
  return jobs;
}

describe('database password environments', () => {
  it('names an environment that holds the password in every job that uses it', () => {
    const jobs = passwordJobs();
    // Guards the job split against silently matching nothing.
    expect(jobs.length).toBeGreaterThanOrEqual(13);
    for (const { name, body } of jobs) {
      const expected = REVIEWED_JOBS.includes(name) ? REVIEWED : UNREVIEWED;
      expect(body, name).toContain(`\n    ${expected}`);
    }
  });
});
