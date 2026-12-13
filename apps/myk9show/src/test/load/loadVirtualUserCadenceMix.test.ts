import { describe, expect, it } from 'vitest';
import { buildSessionAssignments } from './loadAssignments';
import { planGeneration } from './loadGenerationPlan';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import { DISTRIBUTED_G9_SHARD_COUNT, selectShardAssignments } from './loadShard';
import {
  DEFAULT_SUBSCRIBED_PERCENT,
  describeCadenceMix,
  isSubscribedReader,
  subscribedPercentFromEnv,
} from './loadVirtualUserCadenceMix';
import { VirtualUserFleet } from './loadVirtualUserFleet';

describe('subscribedPercentFromEnv', () => {
  it('defaults to the documented mix', () => {
    expect(subscribedPercentFromEnv({})).toBe(DEFAULT_SUBSCRIBED_PERCENT);
  });

  it('takes the explicit percent, including 0 for the all-60 s worst case', () => {
    expect(subscribedPercentFromEnv({ LOAD_TEST_SUBSCRIBED_PERCENT: '0' })).toBe(0);
    expect(subscribedPercentFromEnv({ LOAD_TEST_SUBSCRIBED_PERCENT: '35' })).toBe(35);
    expect(subscribedPercentFromEnv({ LOAD_TEST_SUBSCRIBED_PERCENT: '100' })).toBe(100);
  });

  it('keeps the older all-connected switch meaning 100, and lets the percent win', () => {
    expect(subscribedPercentFromEnv({ LOAD_TEST_SUBSCRIBED_CADENCE: 'true' })).toBe(100);
    expect(
      subscribedPercentFromEnv({
        LOAD_TEST_SUBSCRIBED_CADENCE: 'true',
        LOAD_TEST_SUBSCRIBED_PERCENT: '0',
      })
    ).toBe(0);
  });

  it.each(['101', '-1', '12.5', 'abc', '8 0'])('rejects %s rather than run another mix', value => {
    expect(() => subscribedPercentFromEnv({ LOAD_TEST_SUBSCRIBED_PERCENT: value })).toThrow(
      /whole number from 0 to 100/
    );
  });
});

describe('isSubscribedReader', () => {
  const share = (percent: number, readers: number) =>
    Array.from({ length: readers }, (_, sequence) => isSubscribedReader(sequence, percent)).filter(
      Boolean
    ).length;

  it('puts nobody on the connected cadence at 0 and everybody at 100', () => {
    expect(share(0, 358)).toBe(0);
    expect(share(100, 358)).toBe(358);
  });

  it('splits evenly to within one reader at any prefix', () => {
    for (const percent of [10, 33, 50, 80]) {
      for (const readers of [1, 7, 100, 248, 358]) {
        expect(Math.abs(share(percent, readers) - (readers * percent) / 100)).toBeLessThan(1);
      }
    }
  });
});

describe('fleet cadence mix', () => {
  const fleet = (subscribedPercent: number) => {
    const plan = planGeneration(buildSessionAssignments(G9_NORMAL_SCENARIO), {
      browserReaderSample: DISTRIBUTED_G9_SHARD_COUNT,
    });
    return new VirtualUserFleet(plan.virtualUser, {
      supabaseUrl: 'https://fixture.supabase.co',
      anonKey: 'anon',
      accessTokenFor: () => 'token',
      classColumnSelect: 'id,updated_at',
      onSample: () => {},
      subscribedPercent,
    });
  };

  it('reports the mix it runs and accounts for every reader', () => {
    const mix = fleet(80).cadenceMix;
    expect(mix.configuredSubscribedPercent).toBe(80);
    expect(mix.subscribedReaders + mix.sixtySecondReaders).toBe(fleet(80).size);
    expect(Math.abs(mix.subscribedReaders - fleet(80).size * 0.8)).toBeLessThan(1);
  });

  it('holds the configured share on every shard of the 16-shard topology', () => {
    // Shards take sequence % 16, so a spread keyed on the global sequence would put
    // every connected reader on the odd shards at 50%.
    const plan = planGeneration(buildSessionAssignments(G9_NORMAL_SCENARIO), {
      browserReaderSample: DISTRIBUTED_G9_SHARD_COUNT,
    });
    for (const percent of [50, 80]) {
      let subscribed = 0;
      let total = 0;
      for (let index = 0; index < DISTRIBUTED_G9_SHARD_COUNT; index += 1) {
        const shardReaders = selectShardAssignments(plan.virtualUser, {
          index,
          count: DISTRIBUTED_G9_SHARD_COUNT,
        });
        const mix = new VirtualUserFleet(shardReaders, {
          supabaseUrl: 'https://fixture.supabase.co',
          anonKey: 'anon',
          accessTokenFor: () => 'token',
          classColumnSelect: 'id,updated_at',
          onSample: () => {},
          subscribedPercent: percent,
        }).cadenceMix;
        expect(
          Math.abs(mix.subscribedReaders - (shardReaders.length * percent) / 100)
        ).toBeLessThan(1);
        subscribed += mix.subscribedReaders;
        total += shardReaders.length;
      }
      expect(Math.abs(subscribed - (total * percent) / 100)).toBeLessThan(
        DISTRIBUTED_G9_SHARD_COUNT / 2
      );
    }
  });

  it('keeps the all-60 s worst case available', () => {
    const mix = fleet(0).cadenceMix;
    expect(mix.subscribedReaders).toBe(0);
    expect(mix.sixtySecondReaders).toBe(fleet(0).size);
  });
});

describe('describeCadenceMix', () => {
  it('names the mix', () => {
    expect(
      describeCadenceMix({
        configuredSubscribedPercent: 80,
        subscribedReaders: 198,
        sixtySecondReaders: 50,
      })
    ).toBe('80% connected (3 to 5 min): 198 readers connected / 50 readers at 60 s');
  });
});
