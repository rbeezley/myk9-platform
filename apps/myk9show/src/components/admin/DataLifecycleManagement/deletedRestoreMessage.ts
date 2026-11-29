/**
 * The toast for a restore that failed. A refusal the server will repeat (MK013:
 * a parent is still deleted) is not transient, so "try again" is the wrong advice:
 * say the RPC's own plain reason instead.
 */
export function restoreFailureMessage(label: string, error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (code === 'MK013') {
    return typeof message === 'string' && message.trim()
      ? message.trim()
      : `This ${label.toLowerCase()} can't come back while its parent is deleted. Restore the parent first.`;
  }
  return `Couldn't restore ${label}. Please try again.`;
}
