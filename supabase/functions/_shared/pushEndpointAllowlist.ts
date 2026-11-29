// Push endpoints the server may send to (MYK9-2402, MYK9-2602). Every server-side sender
// reaches it through _shared/pushSend.ts. A send is a server-side request
// to the stored URL, so only the push services browsers use are reachable: https, one of
// these hosts, no userinfo, no explicit port. It is checked here, before every send in every mode, and not
// when a subscription is stored: claim_my_push_subscription must keep handing a shared
// browser's endpoint to the new account, whatever its host.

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
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (!HOST_PATTERN.test(host)) return false;
  if (EXACT_HOSTS.has(host)) return true;
  return HOST_SUFFIXES.some(suffix => host.length > suffix.length && host.endsWith(suffix));
}
