// Push endpoints page-operator may send to (MYK9-2402). A send is a server-side request
// to the stored URL, so only the push services browsers use are reachable: https, one of
// these hosts, no userinfo. private.is_allowed_push_endpoint() applies the same list in
// claim_my_push_subscription(); this check runs again before every send, in every mode,
// so a row stored before the allowlist (or written another way) is never contacted.

const EXACT_HOSTS = new Set(['fcm.googleapis.com', 'web.push.apple.com']);
const HOST_SUFFIXES = ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'];
const HOST_PATTERN = /^[a-z0-9.-]+$/;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!HOST_PATTERN.test(host)) return false;
  if (EXACT_HOSTS.has(host)) return true;
  return HOST_SUFFIXES.some(suffix => host.length > suffix.length && host.endsWith(suffix));
}
