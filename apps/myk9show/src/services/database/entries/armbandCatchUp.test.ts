import { describe, expect, it } from 'vitest';
import { noteArmbandCatchUp, takeArmbandCatchUp } from './armbandCatchUp';

describe('armbandCatchUp', () => {
  it('hands the catch-up over once, then nothing', async () => {
    noteArmbandCatchUp(Promise.resolve(true), 1_000);
    const taken = takeArmbandCatchUp(2_000);
    expect(taken).not.toBeNull();
    await expect(taken).resolves.toBe(true);
    expect(takeArmbandCatchUp(2_000)).toBeNull();
  });

  it('drops a handle that outlived its read', () => {
    noteArmbandCatchUp(Promise.resolve(true), 1_000);
    expect(takeArmbandCatchUp(1_000 + 16_000)).toBeNull();
  });
});
