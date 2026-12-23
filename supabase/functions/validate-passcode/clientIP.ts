/** Resolve the client address using headers supplied by the edge proxy. */
export function getClientIP(req: Request): string | null {
  const cfIP = req.headers.get('cf-connecting-ip');
  if (cfIP?.trim()) return cfIP.trim();

  const realIP = req.headers.get('x-real-ip');
  if (realIP?.trim()) return realIP.trim();

  // X-Forwarded-For is caller-controlled unless the edge proxy overwrites it.
  // Do not use an arbitrary hop as an identity when trusted headers are absent.
  return null;
}

/**
 * The key sign-in limits are counted under: an IPv4 address as is, an IPv6 address by its
 * /64 (one network hands out many), and one shared key when no address is known.
 */
export function getNetworkKey(ip: string | null): string {
  if (!ip) return 'unknown';
  const address = ip.toLowerCase().split('%')[0]!;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1]!;
  if (!address.includes(':')) return address;

  const [head = '', tail] = address.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(8 - headGroups.length - tailGroups.length, 0);
  const groups = [...headGroups, ...Array<string>(zeros).fill('0'), ...tailGroups];

  return `${groups
    .slice(0, 4)
    .map(group => group.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
