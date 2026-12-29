import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// MYK9-3773: `main` requires the `Build` and `proof` check names. GitHub counts a
// skipped required check as passed, and any job reporting the same name is read
// as that check, so these pin what the workflow files must keep true.
const dir = resolve(import.meta.dirname, '../../.github/workflows');
const read = (file: string) => readFileSync(resolve(dir, file), 'utf8');

/** Check names each job reports: its `name:`, or its id when it has none. */
function checkNames(source: string): string[] {
  const jobs = source.split(/^jobs:$/m)[1] ?? '';
  const blocks = jobs.split(/^(?= {2}[\w-]+:$)/m);
  return blocks.flatMap(block => {
    const id = block.match(/^ {2}([\w-]+):$/m)?.[1];
    if (!id) return [];
    return [block.match(/^ {4}name: (.*)$/m)?.[1] ?? id];
  });
}

const reporters = (check: string) =>
  readdirSync(dir)
    .filter(file => file.endsWith('.yml'))
    .flatMap(file =>
      checkNames(read(file))
        .filter(name => name === check)
        .map(() => file)
    );

describe('required checks on main', () => {
  it.each([
    ['Build', 'ci.yml'],
    ['proof', 'batch3-verification.yml'],
  ])('%s is reported by exactly one job, in %s', (check, file) => {
    expect(reporters(check)).toEqual([file]);
  });

  const proof = read('batch3-verification.yml');

  it('runs the proof on every pull request and merge-queue commit', () => {
    const triggers = proof.split(/^permissions:$/m)[0];
    expect(triggers).toMatch(/^ {2}pull_request:$/m);
    expect(triggers).toMatch(/^ {2}merge_group:$/m);
    expect(triggers).not.toMatch(
      /^\s+(paths|paths-ignore|branches|types: \[(?!checks_requested))/m
    );
  });

  it('never skips the proof job or swallows its failure', () => {
    const job = proof.split(/^jobs:$/m)[1];
    expect(job).not.toMatch(/^ {4}(if|needs|continue-on-error):/m);
    expect(job).not.toMatch(/^\s+continue-on-error:/m);
  });
});
