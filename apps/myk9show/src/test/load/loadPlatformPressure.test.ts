import { describe, expect, it } from 'vitest';
import {
  parsePressureCounters,
  pressureInterval,
  renderPressureEvidence,
  summarizePressureSeries,
} from './loadPlatformPressure';
import { parsePrometheusResourceCounters } from './loadPlatformSampler';

const MIB = 1024 * 1024;

interface Reading {
  user: number;
  system: number;
  iowait: number;
  idle: number;
  steal?: number;
  memAvailableMb?: number;
  swapUsedMb?: number;
  pswpin?: number;
  pswpout?: number;
  majfault?: number;
  oom?: number;
  ioSeconds?: number;
  readMb?: number;
  writtenMb?: number;
}

function response(reading: Reading, omit: readonly string[] = []): string {
  const lines = [
    `node_cpu_seconds_total{cpu="0",mode="user"} ${reading.user}`,
    `node_cpu_seconds_total{cpu="0",mode="system"} ${reading.system}`,
    `node_cpu_seconds_total{cpu="0",mode="iowait"} ${reading.iowait}`,
    `node_cpu_seconds_total{cpu="0",mode="idle"} ${reading.idle}`,
    `node_cpu_seconds_total{cpu="0",mode="steal"} ${reading.steal ?? 0}`,
    `node_memory_MemTotal_bytes ${1000 * MIB}`,
    `node_memory_MemAvailable_bytes ${(reading.memAvailableMb ?? 500) * MIB}`,
    `node_memory_Committed_AS_bytes ${1900 * MIB}`,
    `node_memory_SwapTotal_bytes ${2000 * MIB}`,
    `node_memory_SwapFree_bytes ${(2000 - (reading.swapUsedMb ?? 400)) * MIB}`,
    `node_vmstat_pswpin ${reading.pswpin ?? 0}`,
    `node_vmstat_pswpout ${reading.pswpout ?? 0}`,
    `node_vmstat_pgmajfault ${reading.majfault ?? 0}`,
    `node_vmstat_oom_kill ${reading.oom ?? 0}`,
    `node_disk_io_time_seconds_total{device="nvme0n1"} ${reading.ioSeconds ?? 0}`,
    `node_disk_read_bytes_total{device="nvme0n1"} ${(reading.readMb ?? 0) * MIB}`,
    `node_disk_written_bytes_total{device="nvme0n1"} ${(reading.writtenMb ?? 0) * MIB}`,
  ];
  return lines.filter(line => !omit.some(name => line.startsWith(name))).join('\n');
}

function counters(text: string) {
  return { ...parsePrometheusResourceCounters(text), pressure: parsePressureCounters(text) };
}

const BASE: Reading = { user: 100, system: 50, iowait: 10, idle: 1000 };

describe('pressureInterval', () => {
  it('separates processor work from disk wait and reports memory, swap and disk rates', () => {
    const sample = pressureInterval(
      counters(response({ ...BASE, ioSeconds: 5, readMb: 100, writtenMb: 50 })),
      counters(
        response({
          user: 120,
          system: 55,
          iowait: 55,
          idle: 1010,
          steal: 5,
          memAvailableMb: 120,
          swapUsedMb: 900,
          pswpin: 600,
          pswpout: 1200,
          majfault: 300,
          ioSeconds: 55,
          readMb: 700,
          writtenMb: 350,
        })
      ),
      1_000_000,
      60
    );

    // 85 s of CPU time: 20 user, 5 system, 45 iowait, 10 idle, 5 steal.
    expect(sample).toMatchObject({
      cpuUserPercent: 23.5,
      cpuSystemPercent: 5.9,
      cpuExecutionPercent: 29.4,
      cpuIowaitPercent: 52.9,
      cpuStealPercent: 5.9,
      memAvailableMb: 120,
      memUsedMb: 880,
      memCommittedMb: 1900,
      swapUsedMb: 900,
      swapInPagesPerSec: 10,
      swapOutPagesPerSec: 20,
      majorFaultsPerSec: 5,
      oomKills: 0,
      diskReadMbPerSec: 10,
      diskWriteMbPerSec: 5,
      flags: [],
    });
  });

  it('flags unchanged CPU counters as stale instead of reporting 0%', () => {
    const same = counters(response(BASE));
    const sample = pressureInterval(same, same, 1, 60);
    expect(sample.cpuExecutionPercent).toBeNull();
    expect(sample.cpuIowaitPercent).toBeNull();
    expect(sample.flags).toContain('stale-cpu');
  });

  it('flags a counter that went backwards as a reset and gives no rate', () => {
    const sample = pressureInterval(
      counters(response({ ...BASE, pswpout: 5000 })),
      counters(response({ ...BASE, user: 130, pswpout: 10 })),
      1,
      60
    );
    expect(sample.swapOutPagesPerSec).toBeNull();
    expect(sample.flags).toContain('counter-reset');
  });

  it('counts out-of-memory kills in the interval', () => {
    const sample = pressureInterval(
      counters(response({ ...BASE, oom: 1 })),
      counters(response({ ...BASE, user: 130, oom: 3 })),
      1,
      60
    );
    expect(sample.oomKills).toBe(2);
  });

  it('flags an interval that spans a lost sample', () => {
    const sample = pressureInterval(
      counters(response(BASE)),
      counters(response({ ...BASE, user: 130 })),
      1,
      120
    );
    expect(sample.flags).toContain('gap');
  });

  it('reports metrics the response omitted as missing, never as zero', () => {
    const sample = pressureInterval(
      counters(response(BASE, ['node_vmstat_pswpin', 'node_memory_SwapFree_bytes'])),
      counters(
        response({ ...BASE, user: 130 }, ['node_vmstat_pswpin', 'node_memory_SwapFree_bytes'])
      ),
      1,
      60
    );
    expect(sample.swapInPagesPerSec).toBeNull();
    expect(sample.swapUsedMb).toBeNull();
    expect(sample.swapOutPagesPerSec).toBe(0);
    expect(sample.flags).toContain('missing-metrics');
  });

  it('parses label-less memory metrics and ignores unrelated lines', () => {
    const parsed = parsePressureCounters(
      '# HELP x\nnode_memory_MemAvailable_bytes 1024\nnode_other 3\nnot a metric'
    );
    expect(parsed.memAvailableBytes).toBe(1024);
    expect(parsed.swapFreeBytes).toBeUndefined();
  });
});

describe('pressureInterval edge cases (review of PR 5424)', () => {
  it('gives a stale interval no rates, so it cannot dilute a mean', () => {
    const same = counters(response({ ...BASE, ioSeconds: 5, readMb: 10 }));
    const sample = pressureInterval(same, same, 1, 60);
    expect(sample.swapInPagesPerSec).toBeNull();
    expect(sample.majorFaultsPerSec).toBeNull();
    expect(sample.diskReadMbPerSec).toBeNull();
  });

  it('leaves every field unknown on a stale interval, gauges and OOM kills included', () => {
    const same = counters(response({ ...BASE, memAvailableMb: 500, swapUsedMb: 400, oom: 2 }));
    const sample = pressureInterval(same, same, 1, 60);
    expect(sample).toMatchObject({
      memAvailableMb: null,
      memUsedMb: null,
      memCommittedMb: null,
      swapUsedMb: null,
      oomKills: null,
    });
    const summary = summarizePressureSeries([sample]);
    expect(summary?.oomKills).toBeNull();
    expect(summary?.memAvailableMinMb).toBeNull();
  });

  it('reports OOM kills as n/a when a sample has no oomKills value at all', () => {
    const calm = pressureInterval(
      counters(response(BASE)),
      counters(response({ ...BASE, user: 130 })),
      1,
      60
    );
    const old = { ...calm, oomKills: undefined } as unknown as typeof calm;
    expect(summarizePressureSeries([old])?.oomKills).toBeNull();
  });

  it('treats a CPU counter reset as a reset, not as a stale read or a fabricated share', () => {
    const sample = pressureInterval(
      counters(response({ ...BASE, iowait: 500, steal: 50 })),
      // user and idle restarted near zero; iowait and steal advanced slightly.
      counters(response({ user: 1, system: 1, iowait: 501, idle: 1, steal: 51 })),
      1,
      60
    );
    expect(sample.flags).toContain('counter-reset');
    expect(sample.flags).not.toContain('stale-cpu');
    expect(sample.cpuIowaitPercent).toBeNull();
    expect(sample.cpuStealPercent).toBeNull();
  });

  it('reports a reset disk device as a reset, not as missing metrics', () => {
    const sample = pressureInterval(
      counters(response({ ...BASE, ioSeconds: 500, readMb: 900, writtenMb: 900 })),
      counters(response({ ...BASE, user: 130, ioSeconds: 2, readMb: 1, writtenMb: 1 })),
      1,
      60
    );
    expect(sample.flags).toContain('counter-reset');
    expect(sample.flags).not.toContain('missing-metrics');
  });

  it('reports OOM kills as n/a, not 0, when the counter was never exposed', () => {
    const series = [
      pressureInterval(
        counters(response(BASE, ['node_vmstat_oom_kill'])),
        counters(response({ ...BASE, user: 130 }, ['node_vmstat_oom_kill'])),
        1,
        60
      ),
    ];
    expect(summarizePressureSeries(series)?.oomKills).toBeNull();
    expect(renderPressureEvidence(series, 0)).toContain('out-of-memory kills: n/a');
  });

  it('warns that peaks are lower bounds when a counter reset happened', () => {
    const reset = pressureInterval(
      counters(response({ ...BASE, pswpout: 5000 })),
      counters(response({ ...BASE, user: 130, pswpout: 10 })),
      1,
      60
    );
    expect(renderPressureEvidence([reset], 0)).toContain('lower bounds');
  });
});

describe('pressure summary and report', () => {
  const calm = pressureInterval(
    counters(response(BASE)),
    counters(response({ ...BASE, user: 110, idle: 1050 })),
    60_000,
    60
  );
  const stale = pressureInterval(counters(response(BASE)), counters(response(BASE)), 120_000, 60);

  it('summarizes peaks and counts telemetry problems', () => {
    const summary = summarizePressureSeries([calm, stale]);
    expect(summary).toMatchObject({
      samples: 2,
      staleSamples: 1,
      missingMetricSamples: 0,
      memAvailableMinMb: 500,
      oomKills: 0,
    });
  });

  it('renders a section even when no sample landed', () => {
    expect(renderPressureEvidence(undefined)).toContain('missing');
  });

  it('renders the table and says the peaks are lower bounds when samples were lost', () => {
    const text = renderPressureEvidence([calm, stale], 0);
    expect(text).toContain('| +60 s | 60 s |');
    expect(text).toContain('stale-cpu');
    expect(text).toContain('lower bounds');
  });
});
