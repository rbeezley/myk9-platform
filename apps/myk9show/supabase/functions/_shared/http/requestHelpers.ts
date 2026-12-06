// apps/myk9show/supabase/functions/_shared/http/requestHelpers.ts
// Request/response helpers shared by the myK9Show `Deno.serve` functions.
// CORS origins and headers come from ./cors.ts (a byte-identical copy of the
// root-tree file; corsParity.test.ts keeps the two one rule).

/** JSON response carrying the request's CORS headers. 204 sends no body. */
export function corsResponse(
  corsHeaders: Record<string, string>,
  body: string | object | null,
  status = 200
): Response {
  if (status === 204) {
    return new Response(null, { status, headers: corsHeaders });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export type JsonBodyResult<T> = { ok: true; body: T } | { ok: false; response: Response };

/**
 * Parse a JSON request body. A malformed or non-object body yields a 400
 * `Invalid JSON body` response instead of an exception, so callers never
 * fall into their generic 500 handler for a caller mistake.
 */
export async function readJsonBody<T extends object>(
  req: Request,
  corsHeaders: Record<string, string>
): Promise<JsonBodyResult<T>> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return { ok: false, response: corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400) };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, response: corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400) };
  }
  return { ok: true, body: parsed as T };
}
