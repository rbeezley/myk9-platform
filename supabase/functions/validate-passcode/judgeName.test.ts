import { describe, expect, it } from 'vitest';

import { readJudgeName } from './judgeName';

const read =
  (data: unknown, error: unknown = null) =>
  async () => ({ data, error });

describe('readJudgeName (MYK9-3705)', () => {
  it('joins the first and last name', async () => {
    expect(await readJudgeName(read({ first_name: 'Pat', last_name: 'Morgan' }))).toBe(
      'Pat Morgan'
    );
  });

  it('gives no name rather than failing the sign-in', async () => {
    expect(await readJudgeName(read(null))).toBeNull();
    expect(await readJudgeName(read({ first_name: 'Pat' }, new Error('x')))).toBeNull();
    expect(await readJudgeName(read({ first_name: ' ', last_name: null }))).toBeNull();
    expect(
      await readJudgeName(async () => {
        throw new Error('offline');
      })
    ).toBeNull();
  });
});
