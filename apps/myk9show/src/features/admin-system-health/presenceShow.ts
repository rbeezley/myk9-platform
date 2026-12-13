/** Finds the show a device is working in from its address (MYK9-3023). Null when not in a show. */
const SHOW_PATH =
  /^\/(?:shows|at-show|tv)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

export function showIdFromPath(pathname: string): string | null {
  return SHOW_PATH.exec(pathname)?.[1]?.toLowerCase() ?? null;
}
