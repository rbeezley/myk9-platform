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
    const name = block.match(/^ {4}name:\s*(.*?)\s*(?:#.*)?$/m)?.[1];
    return [name?.replace(/^(['"])(.*)\1$/, '$2') ?? id];
  });
}

const reporters = (check: string) =>
  readdirSync(dir)
    .filter(file => /\.ya?ml$/.test(file))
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
    // The whole `on:` block, so no filter can narrow a trigger in any YAML spelling.
    const triggers = proof
      .slice(proof.indexOf('\non:\n') + 1, proof.indexOf('\npermissions:'))
      .split('\n')
      .filter(line => line.trim() && !line.trim().startsWith('#'));
    expect(triggers).toEqual([
      'on:',
      '  workflow_dispatch:',
      '  pull_request:',
      '  merge_group:',
      '    types: [checks_requested]',
    ]);
  });

  it('never skips the proof job or swallows its failure', () => {
    const job = proof.split(/^jobs:$/m)[1];
    expect(job).not.toMatch(/^ {4}(if|needs|continue-on-error):/m);
    expect(job).not.toMatch(/^\s+continue-on-error:/m);
  });
});
