/**
 * MYK9-3550: `people_directory_stamp()` must hash every column the directory download
 * reads, or a change to one would leave the saved copy looking current.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PEOPLE_MAPPER_COLUMNS } from '@/services/database/users/peopleColumns';
import { JUDGE_QUALIFICATIONS_SELECT } from '@/services/database/users/allPeoplePaged';

const MIGRATIONS = resolve(__dirname, '../../../../../supabase/migrations');

function latestStampDefinition(): string {
  const source = readdirSync(MIGRATIONS)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(name => readFileSync(resolve(MIGRATIONS, name), 'utf8'))
    .filter(sql => /FUNCTION public\.people_directory_stamp\(\)\s+RETURNS/.test(sql))
    .at(-1);
  if (!source) throw new Error('No migration defines people_directory_stamp()');
  return source.replace(/--.*$/gm, '');
}

const columnsBetween = (sql: string, from: string, to: string): string[] => {
  const match = new RegExp(`SELECT\\s+(${from}[\\s\\S]*?)\\s+FROM public\\.${to}`).exec(sql);
  if (!match) throw new Error(`No select from ${to} found`);
  return match[1]!.split(',').map(column => column.trim().replace(/^jq\./, ''));
};

describe('people_directory_stamp() columns', () => {
  const sql = latestStampDefinition();

  it('hashes the people columns the download reads', () => {
    expect(columnsBetween(sql, 'id,', 'people').sort()).toEqual(
      PEOPLE_MAPPER_COLUMNS.split(',')
        .map(column => column.trim())
        .sort()
    );
  });

  it('hashes the judge qualification columns the download reads', () => {
    const downloaded = /\(([\s\S]*)\)/
      .exec(JUDGE_QUALIFICATIONS_SELECT)![1]!
      .split(',')
      .map(column => column.trim());
    expect(columnsBetween(sql, 'jq\\.', 'judge_qualifications').sort()).toEqual(
      [...downloaded, 'person_id'].sort()
    );
  });
});
