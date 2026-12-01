/**
 * "Is my fix deployed?" probe (MYK9-2661, LESSONS deploy-probe-unique-string).
 *
 *   pnpm qa:deploy-probe --string "<phrase>" [--base <rev>] [--url <origin>]
 *
 * 1. Refuses (exit 2) when the phrase already exists in the base tree, naming the file:
 *    a phrase that predates the change proves nothing about the change.
 * 2. Otherwise crawls the live chunk graph from index.html (entry chunk plus lazily
 *    imported chunks) and reports `present in <chunk>` or `absent`, with the build-sha.txt read.
 *
 * Exit codes: 0 present, 1 absent (whole graph read), 2 refused or usage error, 3 network error
 *   or an incomplete crawl (chunk cap reached, or a chunk could not be read).
 */
import { spawnSync } from 'node:child_process';

export const DEFAULT_ORIGIN = 'https://myk9show.com';
export const DEFAULT_BASE = 'origin/main~1';
export const DEFAULT_PATHSPECS: string[] = [];
export const CHUNK_CAP = 3000;

export type FetchLike = (
  url: string
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface ProbeDeps {
  fetch: FetchLike;
  cwd: string;
  out: (line: string) => void;
  err: (line: string) => void;
  pathspecs?: string[];
  chunkCap?: number;
}

export class NetworkError extends Error {}

/** Files in `base` containing `phrase` (fixed string). Throws when git cannot answer. */
export function baseTreeMatches(
  phrase: string,
  base: string,
  cwd: string,
  pathspecs: string[] = DEFAULT_PATHSPECS
): string[] {
  const res = spawnSync('git', ['grep', '-F', '-l', '-e', phrase, base, '--', ...pathspecs], {
    cwd,
    encoding: 'utf8',
  });
  if (res.error) throw res.error;
  if (res.status === 1) return [];
  if (res.status !== 0) throw new Error(`git grep failed on ${base}: ${res.stderr.trim()}`);
  const prefix = `${base}:`;
  return res.stdout
    .split('\n')
    .filter(Boolean)
    .map(line => (line.startsWith(prefix) ? line.slice(prefix.length) : line));
}

/** Same-origin JS chunk URLs referenced by `text`, resolved against `from`. */
export function chunkRefs(text: string, from: string, origin: string): string[] {
  const found = new Set<string>();
  const add = (ref: string, baseUrl: string, keepQuery = false) => {
    try {
      const url = new URL(ref, baseUrl);
      if (url.origin === origin)
        found.add(url.origin + url.pathname + (keepQuery ? url.search : ''));
    } catch {
      // not a URL; ignore
    }
  };
  // Classic `<script src>` files outside assets/ (`/theme-init.js?v=1`) load before React too.
  for (const m of text.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/gi)) {
    if (m[1] && /\.js(?:\?|$)/.test(m[1])) add(m[1], from, true);
  }
  // Absolute URLs are judged whole (an off-origin one must not leak in as a bare assets/ path).
  // `(?![\w.-])` ends a ref at `.js`, so `x.json` or `x.js.map` is never read as `x.js`.
  const bare = text.replace(/https?:\/\/[^\s"'`)]+?\.js(?![\w.-])/g, abs => {
    add(abs, from);
    return '';
  });
  // Production nests chunks (`assets/scripts/index-<hash>.js`), so allow subdirectories.
  for (const m of bare.matchAll(/(?:\/)?assets\/(?:[\w.-]+\/)*[\w.-]+\.js(?![\w.-])/g)) {
    add(m[0].replace(/^\/?/, '/'), origin + '/');
  }
  // `./x.js` and `../x.js`, whole: matching only `./x.js` inside `../x.js` reads a sibling.
  for (const m of bare.matchAll(/(?<![\w.])\.{1,2}\/(?:[\w.-]+\/)*[\w.-]+\.js(?![\w.-])/g)) {
    add(m[0], from);
  }
  return [...found];
}

/**
 * The phrase as a bundle may hold it: raw, JSON-escaped, with non-ASCII as `\uXXXX`, and each
 * of those inside a single-quoted literal (`couldn\'t`), the form the production minifier emits.
 */
export function variants(phrase: string): string[] {
  const escaped = JSON.stringify(phrase).slice(1, -1);
  const ascii = [...escaped]
    .map(c => {
      const code = c.charCodeAt(0);
      return code > 127 && c.length === 1 ? `\\u${code.toString(16).padStart(4, '0')}` : c;
    })
    .join('');
  const forms = [phrase, escaped, ascii];
  return [...new Set([...forms, ...forms.map(f => f.replace(/'/g, "\\'"))])];
}

/** A host's catch-all rewrite answers a missing chunk with index.html: that chunk was not read. */
const isHtml = (text: string): boolean => /^\s*<(?:!doctype|html)\b/i.test(text);

export interface CrawlResult {
  foundIn: string | null;
  visited: number;
  skipped: string[];
  capped: boolean;
}

export async function crawl(
  phrase: string,
  origin: string,
  fetchFn: FetchLike,
  cap = CHUNK_CAP
): Promise<CrawlResult> {
  const needles = variants(phrase);
  const hit = (text: string) => needles.some(n => text.includes(n));
  // Every network step, the body read included, fails as a NetworkError (exit 3), never "absent".
  const get = async (url: string) => {
    try {
      const res = await fetchFn(url);
      return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : '' };
    } catch (e) {
      throw new NetworkError(`${url}: ${(e as Error).message}`);
    }
  };
  const indexUrl = `${origin}/index.html`;
  const index = await get(indexUrl);
  if (!index.ok) throw new NetworkError(`${indexUrl}: HTTP ${index.status}`);
  const indexText = index.text;
  if (hit(indexText)) return { foundIn: indexUrl, visited: 1, skipped: [], capped: false };

  const queue = chunkRefs(indexText, indexUrl, origin);
  // No chunk found means the crawler cannot read this bundle's layout: that is not "absent".
  if (queue.length === 0) throw new NetworkError(`${indexUrl}: no script chunks referenced`);
  const seen = new Set(queue);
  const skipped: string[] = [];
  let visited = 1;
  let capped = false;
  while (queue.length) {
    if (visited > cap) {
      capped = true;
      break;
    }
    const url = queue.shift() as string;
    const res = await get(url);
    visited += 1;
    if (!res.ok || isHtml(res.text)) {
      skipped.push(`${url} (${res.ok ? 'HTML fallback, not a script' : `HTTP ${res.status}`})`);
      continue;
    }
    const text = res.text;
    if (hit(text)) return { foundIn: url, visited, skipped, capped };
    for (const next of chunkRefs(text, url, origin)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return { foundIn: null, visited, skipped, capped };
}

/** The deployed commit SHA, or null when the stamp is missing or is not a SHA (an HTML fallback). */
async function readBuildSha(origin: string, fetchFn: FetchLike): Promise<string | null> {
  try {
    const res = await fetchFn(`${origin}/build-sha.txt`);
    const sha = res.ok ? (await res.text()).trim() : '';
    return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

interface Args {
  phrase?: string;
  base: string;
  origin: string;
}

function parseArgs(argv: string[]): Args | string {
  const args: Args = { base: DEFAULT_BASE, origin: DEFAULT_ORIGIN };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--string' || flag === '--base' || flag === '--url') {
      if (value === undefined) return `${flag} needs a value`;
      i += 1;
      if (flag === '--string') args.phrase = value;
      else if (flag === '--base') args.base = value;
      else args.origin = value.replace(/\/+$/, '');
    } else {
      return `unknown argument ${flag}`;
    }
  }
  if (!args.phrase) return '--string "<phrase>" is required';
  // git grep reads a multi-line pattern as one pattern per line, so the refusal would misjudge it.
  if (/[\r\n]/.test(args.phrase)) return '--string must be one line';
  return args;
}

export async function run(argv: string[], deps: ProbeDeps): Promise<number> {
  const parsed = parseArgs(argv);
  if (typeof parsed === 'string') {
    deps.err(`deploy-probe: ${parsed}`);
    deps.err('usage: pnpm qa:deploy-probe --string "<phrase>" [--base <rev>] [--url <origin>]');
    return 2;
  }
  const phrase = parsed.phrase as string;

  let matches: string[];
  try {
    matches = baseTreeMatches(phrase, parsed.base, deps.cwd, deps.pathspecs);
  } catch (e) {
    deps.err(`deploy-probe: cannot check base ${parsed.base}: ${(e as Error).message}`);
    return 2;
  }
  if (matches.length) {
    deps.err(
      `deploy-probe: REFUSED. The phrase already exists in ${parsed.base}, so finding it live proves nothing about your change:`
    );
    for (const file of matches) deps.err(`  ${file}`);
    deps.err('Pick a phrase introduced by the diff.');
    return 2;
  }

  try {
    const result = await crawl(phrase, parsed.origin, deps.fetch, deps.chunkCap);
    const sha = await readBuildSha(parsed.origin, deps.fetch);
    for (const s of result.skipped) deps.err(`deploy-probe: skipped ${s}`);
    if (result.capped)
      deps.err(`deploy-probe: stopped at the ${deps.chunkCap ?? CHUNK_CAP} chunk cap`);
    // A verdict without the build it describes is not evidence: no valid stamp, no verdict.
    if (!sha) {
      deps.err(`deploy-probe: ${parsed.origin}/build-sha.txt is missing or not a commit SHA`);
      return 3;
    }
    if (result.foundIn) {
      deps.out(
        `present in ${result.foundIn} (build-sha.txt: ${sha}; ${result.visited} files read)`
      );
      return 0;
    }
    // "absent" needs the whole graph read: a capped crawl or a skipped chunk may hide the phrase.
    if (result.capped || result.skipped.length) {
      deps.out(
        `incomplete: not found in ${result.visited} files read, but the crawl did not finish (build-sha.txt: ${sha})`
      );
      return 3;
    }
    deps.out(`absent (build-sha.txt: ${sha}; ${result.visited} files read)`);
    return 1;
  } catch (e) {
    // Any failure mid-crawl means the graph was not read: 3, never 1 ("absent").
    const kind = e instanceof NetworkError ? 'network error' : 'error';
    deps.err(`deploy-probe: ${kind}: ${(e as Error).message}`);
    return 3;
  }
}

if (process.argv[1] && /deploy-probe\.ts$/.test(process.argv[1])) {
  run(process.argv.slice(2), {
    fetch: url => fetch(url),
    cwd: process.cwd(),
    out: line => console.log(line),
    err: line => console.error(line),
  }).then(
    code => process.exit(code),
    (e: unknown) => {
      console.error(`deploy-probe: error: ${(e as Error).message}`);
      process.exit(3);
    }
  );
}
