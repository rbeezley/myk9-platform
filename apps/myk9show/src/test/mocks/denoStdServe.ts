// Stand-in for 'https://deno.land/std@0.168.0/http/server.ts' (MYK9-2954).
// A test captures the registered handler with vi.mock; this one refuses to serve.
export function serve(): never {
  throw new Error('serve is not available in vitest: vi.mock the deno.land server module');
}
