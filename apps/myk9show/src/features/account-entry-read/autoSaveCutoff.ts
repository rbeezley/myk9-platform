/**
 * The first end day the automatic offline save still keeps: yesterday (UTC). A show that ended
 * before it is never downloaded by itself, so it can be removed from a device (MYK9-3783).
 */
export function autoSaveCutoff(now: Date = new Date()): string {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
