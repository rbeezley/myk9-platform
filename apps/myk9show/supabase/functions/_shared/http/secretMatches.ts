// apps/myk9show/supabase/functions/_shared/http/secretMatches.ts
// Constant-time comparison of a caller-supplied secret with the configured one.
// Both are hashed first so the comparison length never depends on the secret.
// Fails closed when either side is empty (an unset env var must never match).

export async function secretMatches(
  provided: string | null,
  expected: string | null | undefined
): Promise<boolean> {
  if (!provided || !expected) return false;

  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}
