/**
 * MYK9-3224: virtual-time comparison of per-device caps (docs/plan-request-scheduler.md).
 *
 * THIS IS A MODEL, NOT A MEASUREMENT. The server is a shared-capacity queue: a request started
 * while F requests are in flight across the fleet takes base * max(1, F / capacity). It uses
 * the real scheduler on fake timers, so queueing, lanes and aging are the shipped code. The
 * numbers choose which caps to test on the real harness; they do not replace that run.
 * Run `pnpm vitest run limitSimulation` to print the table.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequestScheduler } from '../requestScheduler';
import { createRequestStats } from '../requestStats';
import type { ReadClass } from '../requestClass';

const DEVICES = 40;
const BASE_MS = 40; // one read on an idle server
const SERVER_CAPACITY = 16; // concurrent reads the server serves at full speed (modelled)

interface Config {
  name: string;
  screen: number;
  background: number;
}

export const CONFIGS: Config[] = [
  { name: 'unlimited (today)', screen: Infinity, background: Infinity },
  { name: 'table cap 4 (today, background only)', screen: Infinity, background: 4 },
  { name: 'S6 B4', screen: 6, background: 4 },
  { name: 'S4 B3', screen: 4, background: 3 },
  { name: 'S3 B2', screen: 3, background: 2 },
  { name: 'S2 B2', screen: 2, background: 2 },
  { name: 'S2 B1', screen: 2, background: 1 },
];

export interface Result {
  name: string;
  firstSyncMs: number;
  screenP95Ms: number;
  fleetPeak: number;
  devicePeak: number;
}

/** A cold device: 36 background table pages and 8 screen reads that start 1 s in. */
async function runFleet(config: Config, rampMs: number, serial = false): Promise<Result> {
  let fleetInFlight = 0;
  let fleetPeak = 0;
  const screenLatencies: number[] = [];
  const firstSyncDone: number[] = [];
  let devicePeak = 0;

  const server = async (): Promise<void> => {
    fleetInFlight++;
    fleetPeak = Math.max(fleetPeak, fleetInFlight);
    const ms = BASE_MS * Math.max(1, fleetInFlight / SERVER_CAPACITY);
    await new Promise(r => setTimeout(r, ms));
    fleetInFlight--;
  };

  const devices = Array.from({ length: DEVICES }, async (_, d) => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: serial
        ? { screen: 1, background: 1 }
        : { screen: config.screen, background: config.background },
      stats,
    });
    // rampMs 120000 is the baseline run's startup ramp; 0 is everyone at the same second.
    await new Promise(r => setTimeout(r, (d * rampMs) / DEVICES));
    const startedAt = Date.now();
    const timed = async (cls: ReadClass): Promise<number> => {
      const t = Date.now();
      await scheduler.run(cls, server);
      return Date.now() - t;
    };
    const syncClass: ReadClass = serial ? 'screen' : 'background';
    const sync = Promise.all(Array.from({ length: 36 }, () => timed(syncClass))).then(() =>
      firstSyncDone.push(Date.now() - startedAt)
    );
    const screen = (async () => {
      await new Promise(r => setTimeout(r, 1_000));
      const lat = await Promise.all(Array.from({ length: 8 }, () => timed('screen')));
      screenLatencies.push(...lat);
    })();
    await Promise.all([sync, screen]);
    devicePeak = Math.max(devicePeak, stats.snapshot().peakInFlightAll);
  });
  await vi.runAllTimersAsync();
  await Promise.all(devices);

  const sorted = [...screenLatencies].sort((a, b) => a - b);
  return {
    name: serial ? 'serial (myK9Q style, 1 in flight)' : config.name,
    firstSyncMs: Math.max(...firstSyncDone),
    screenP95Ms: sorted[Math.floor(sorted.length * 0.95)],
    fleetPeak,
    devicePeak,
  };
}

describe('per-device cap simulation (model, not measurement)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['120 s ramp (baseline run)', 120_000],
    ['simultaneous start (entry opening)', 0],
  ])(
    'compares caps, %s',
    async (label, rampMs) => {
      const results: Result[] = [];
      for (const config of CONFIGS) results.push(await runFleet(config, rampMs));
      results.push(await runFleet(CONFIGS[0], rampMs, true));
      console.log(label);
      console.table(results);

      const unlimited = results[0];
      for (const r of results.slice(1)) {
        expect(r.fleetPeak).toBeLessThanOrEqual(unlimited.fleetPeak);
      }
      // Serial means ONE request in flight per device, screen and sync sharing a single lane.
      expect(results.at(-1)!.devicePeak).toBe(1);
      // Capping a device can only lower the number of its requests in flight.
      expect(results.find(r => r.name === 'S2 B1')!.devicePeak).toBeLessThanOrEqual(3);
    },
    120_000
  );
});
