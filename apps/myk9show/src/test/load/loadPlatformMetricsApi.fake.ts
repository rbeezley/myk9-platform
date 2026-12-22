/**
 * A stand-in for Supabase's Metrics API under fake timers: the counters are a
 * scrape taken once per `refreshMs`, so reads between two refreshes get the same
 * answer. One processor, half idle and half busy, the disk busy a tenth of the time.
 */
export function fakeMetricsApi(
  options: { refreshMs?: number; outage?: { fromMs: number; toMs: number } } = {}
) {
  const refreshMs = options.refreshMs ?? 60_000;
  const origin = Date.now();
  return async () => {
    const elapsed = Date.now() - origin;
    const { outage } = options;
    if (outage && elapsed >= outage.fromMs && elapsed < outage.toMs) {
      throw Object.assign(new Error('down'), { name: 'TimeoutError' });
    }
    // Scrapes started long before the test, so the counters are never zero.
    const seconds = 1_000 + (Math.floor(elapsed / refreshMs) * refreshMs) / 1_000;
    return new Response(
      [
        `node_cpu_seconds_total{cpu="0",mode="idle"} ${seconds / 2}`,
        `node_cpu_seconds_total{cpu="0",mode="user"} ${seconds / 2}`,
        `node_disk_io_time_seconds_total{device="disk0"} ${seconds / 10}`,
        `node_memory_MemTotal_bytes ${1_024 * 1_048_576}`,
        `node_memory_MemAvailable_bytes ${256 * 1_048_576}`,
        `node_memory_SwapTotal_bytes ${1_024 * 1_048_576}`,
        `node_memory_SwapFree_bytes ${624 * 1_048_576}`,
      ].join('\n')
    );
  };
}
