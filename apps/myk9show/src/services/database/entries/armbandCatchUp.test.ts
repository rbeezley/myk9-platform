import { describe, expect, it } from 'vitest';
import { noteArmbandCatchUp, takeArmbandCatchUp } from './armbandCatchUp';

describe('armbandCatchUp', () => {
  it('hands the catch-up over once, then nothing', async () => {
    noteArmbandCatchUp(Promise.resolve(true), 'a1', ['s1', 's2'], 1_000);
    const taken = takeArmbandCatchUp('a1', ['s1'], 2_000);
    expect(taken).not.toBeNull();
    await expect(taken).resolves.toBe(true);
    expect(takeArmbandCatchUp('a1', ['s1'], 2_000)).toBeNull();
  });

  it('drops a handle that outlived its read', () => {
    noteArmbandCatchUp(Promise.resolve(true), 'a1', ['s1'], 1_000);
    expect(takeArmbandCatchUp('a1', ['s1'], 1_000 + 16_000)).toBeNull();
  });

  it('refuses another account, and a show the catch-up did not cover', () => {
    noteArmbandCatchUp(Promise.resolve(true), 'a1', ['s1'], 1_000);
    expect(takeArmbandCatchUp('a2', ['s1'], 1_500)).toBeNull();
    noteArmbandCatchUp(Promise.resolve(true), 'a1', ['s1'], 1_000);
    expect(takeArmbandCatchUp('a1', ['s1', 's2'], 1_500)).toBeNull();
  });
});
