import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chunkRefs, isPlainPhrase, run, type FetchLike, type ProbeDeps } from './deploy-probe';

const ORIGIN = 'https://probe.test';
const BUNDLE = join(__dirname, 'fixtures/deploy-probe');
const COPY_PATH = 'apps/myk9show/src/components/dogs/common/deleteDogDialogCopy.ts';
const OLD_PHRASE = 'restored by an administrator from Admin';
const LAZY_PHRASE = 'Fixture-only phrase: probe me in the lazy page chunk';

const roots: string[] = [];
afterEach(() => {
  roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true }));
});

/** Serves the recorded bundle from disk; an unknown path is a 404. */
const recordedFetch: FetchLike = async url => {
  const rel = new URL(url).pathname.replace(/^\//, '');
  const file = join(BUNDLE, rel);
  if (!existsSync(file)) return { ok: false, status: 404, text: async () => '' };
  return { ok: true, status: 200, text: async () => readFileSync(file, 'utf8') };
};

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd });
}

/** A repo whose path contains a space (this repo's own path does). */
function fixtureRepo(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'deploy probe '));
  roots.push(root);
  git(root, 'init', '-q');
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  return root;
}

function probe(cwd: string, argv: string[], fetchFn: FetchLike = recordedFetch) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: ProbeDeps = { fetch: fetchFn, cwd, out: l => out.push(l), err: l => err.push(l) };
  return run(argv, deps).then(code => ({ code, out: out.join('\n'), err: err.join('\n') }));
}

describe('deploy-probe base-tree refusal', () => {
  it('exits 2 naming the file when the phrase already exists in the base (MYK9-283 shape)', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: `export const copy = "${OLD_PHRASE}";\n` });
    const res = await probe(repo, ['--string', OLD_PHRASE, '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(2);
    expect(res.err).toContain('deleteDogDialogCopy.ts');
    expect(res.out).toBe('');
  });

  it('treats the phrase as a fixed string, not a regex', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: 'a (b) [c] a.b\n' });
    const res = await probe(repo, ['--string', 'a (b) [c]', '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(2);
    const miss = await probe(repo, ['--string', 'a.*b', '--base', 'HEAD', '--url', ORIGIN]);
    expect(miss.err).not.toContain('REFUSED');
  });

  it('checks the whole base tree, not only apps/ and packages/', async () => {
    const repo = fixtureRepo({ 'supabase/functions/x/index.ts': `const m = "${OLD_PHRASE}";\n` });
    const res = await probe(repo, ['--string', OLD_PHRASE, '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(2);
    expect(res.err).toContain('supabase/functions/x/index.ts');
  });

  it('does not refuse a phrase absent from the base, and probes the bundle', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: 'export const copy = "something else";\n' });
    const res = await probe(repo, ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(0);
  });

  it('exits 2 when the base cannot be resolved', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: 'x\n' });
    const res = await probe(repo, ['--string', 'p', '--base', 'no-such-rev', '--url', ORIGIN]);
    expect(res.code).toBe(2);
  });

  it('exits 2 on a missing --string, an unknown flag or a multi-line phrase', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: 'x\n' });
    expect((await probe(repo, [])).code).toBe(2);
    expect((await probe(repo, ['--string', 'p', '--nope'])).code).toBe(2);
    expect((await probe(repo, ['--string', 'a\nb'])).code).toBe(2);
  });
});

describe('deploy-probe bundle crawl (recorded bundle, offline)', () => {
  const repo = () => fixtureRepo({ [COPY_PATH]: 'x\n' });

  it('finds a phrase that lives only in a lazy page chunk and reports build-sha.txt', async () => {
    const res = await probe(repo(), ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(0);
    expect(res.out).toContain('present in https://probe.test/assets/scripts/Page-LAZY55.js');
    expect(res.out).toContain('abcdef0123456789abcdef0123456789abcdef01');
  });

  it('reports absent (exit 1) for a phrase nowhere in the graph', async () => {
    const res = await probe(repo(), [
      '--string',
      'never shipped phrase',
      '--base',
      'HEAD',
      '--url',
      ORIGIN,
    ]);
    expect(res.code).toBe(1);
    expect(res.out).toContain('absent');
    expect(res.out).toContain('abcdef0123456789abcdef0123456789abcdef01');
  });

  it('reports incomplete (exit 3), never absent, when the crawl is cut off before the lazy chunk', async () => {
    const out: string[] = [];
    const deps: ProbeDeps = {
      fetch: recordedFetch,
      cwd: repo(),
      out: l => out.push(l),
      err: () => {},
      chunkCap: 1,
    };
    const code = await run(['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN], deps);
    expect(code).toBe(3);
  });

  it('exits 3 when index.html cannot be fetched', async () => {
    const failing: FetchLike = async () => {
      throw new Error('ECONNRESET');
    };
    const res = await probe(
      repo(),
      ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN],
      failing
    );
    expect(res.code).toBe(3);
  });

  it('exits 3 when index.html answers non-2xx', async () => {
    const down: FetchLike = async () => ({ ok: false, status: 503, text: async () => '' });
    const res = await probe(
      repo(),
      ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN],
      down
    );
    expect(res.code).toBe(3);
  });

  it('exits 3, never "absent", when a chunk body fails mid-read', async () => {
    const flaky: FetchLike = async url => {
      const res = await recordedFetch(url);
      if (!url.endsWith('Page-LAZY55.js')) return res;
      return { ok: true, status: 200, text: () => Promise.reject(new TypeError('terminated')) };
    };
    const res = await probe(repo(), ['--string', 'nope', '--base', 'HEAD', '--url', ORIGIN], flaky);
    expect(res.code).toBe(3);
    expect(res.out).not.toContain('absent');
  });

  it('reads a classic <script src> outside assets/, as a path (query dropped)', async () => {
    const seen: string[] = [];
    const spy: FetchLike = async url => (seen.push(url), recordedFetch(url));
    const phrase = 'Fixture-only theme-init phrase';
    const res = await probe(repo(), ['--string', phrase, '--base', 'HEAD', '--url', ORIGIN], spy);
    expect(res.code).toBe(0);
    expect(seen.filter(u => u.includes('theme-init'))).toEqual([`${ORIGIN}/theme-init.js`]);
  });

  it('exits 3, never "absent", when a missing chunk is answered with the HTML fallback', async () => {
    const spa: FetchLike = async url =>
      url.endsWith('Page-LAZY55.js') ? recordedFetch(`${ORIGIN}/index.html`) : recordedFetch(url);
    const res = await probe(repo(), ['--string', 'nope', '--base', 'HEAD', '--url', ORIGIN], spa);
    expect(res.code).toBe(3);
    expect(res.err).toContain('HTML fallback');
  });

  it('exits 3 with no verdict when build-sha.txt is missing or not a SHA', async () => {
    for (const body of [null, '<!doctype html><html></html>']) {
      const noStamp: FetchLike = async url =>
        url.endsWith('build-sha.txt')
          ? { ok: body !== null, status: body === null ? 404 : 200, text: async () => body ?? '' }
          : recordedFetch(url);
      const res = await probe(
        repo(),
        ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN],
        noStamp
      );
      expect(res.code).toBe(3);
      expect(res.out).toBe('');
    }
  });

  it('exits 3, never "absent", when a chunk answers non-2xx', async () => {
    const gap: FetchLike = async url =>
      url.endsWith('Page-LAZY55.js')
        ? { ok: false, status: 500, text: async () => '' }
        : recordedFetch(url);
    const res = await probe(repo(), ['--string', 'nope', '--base', 'HEAD', '--url', ORIGIN], gap);
    expect(res.code).toBe(3);
    expect(res.out).toContain('incomplete');
  });

  it('exits 3, never "absent", when index.html references no chunk it can read', async () => {
    const bare: FetchLike = async () => ({
      ok: true,
      status: 200,
      text: async () => '<html><body>no scripts</body></html>',
    });
    const res = await probe(
      repo(),
      ['--string', LAZY_PHRASE, '--base', 'HEAD', '--url', ORIGIN],
      bare
    );
    expect(res.code).toBe(3);
  });
});

describe('isPlainPhrase', () => {
  it('accepts plain ASCII words and punctuation that minifiers never escape', () => {
    expect(isPlainPhrase('How fees work')).toBe(true);
    expect(isPlainPhrase('a (b) [c]: d, e.')).toBe(true);
  });

  it.each(["We couldn't start", 'say "hi"', 'a`b', 'a\\b', 'Don’t', 'a\nb', 'tab\there'])(
    'refuses %j, whose bundled bytes can differ from the source',
    phrase => {
      expect(isPlainPhrase(phrase)).toBe(false);
    }
  );

  it('exits 2 before any fetch for a phrase with a quote', async () => {
    const repo = fixtureRepo({ [COPY_PATH]: 'x\n' });
    const res = await probe(repo, ['--string', "couldn't", '--base', 'HEAD', '--url', ORIGIN]);
    expect(res.code).toBe(2);
    expect(res.err).toContain('plain ASCII');
  });
});

describe('chunkRefs', () => {
  it('queues a script src with a query string once, as its path', () => {
    const text = '<script type="module" src="/assets/scripts/main.js?v=2"></script>';
    expect(chunkRefs(text, `${ORIGIN}/index.html`, ORIGIN)).toEqual([
      `${ORIGIN}/assets/scripts/main.js`,
    ]);
  });

  it('follows the nested production layout (assets/scripts/<name>-<hash>.js)', () => {
    const text =
      '<script type="module" src="/assets/scripts/index-mcJzETkL.js"></script>["assets/scripts/router-DQfzJG7m.js"]';
    expect(chunkRefs(text, `${ORIGIN}/index.html`, ORIGIN).sort()).toEqual([
      `${ORIGIN}/assets/scripts/index-mcJzETkL.js`,
      `${ORIGIN}/assets/scripts/router-DQfzJG7m.js`,
    ]);
  });

  it('never reads x.json or x.js.map as a chunk, and resolves ../ against the parent', () => {
    const text = '"assets/data/x.json";"./a.json";"assets/m.js.map";import("../up.js")';
    expect(chunkRefs(text, `${ORIGIN}/assets/scripts/entry.js`, ORIGIN)).toEqual([
      `${ORIGIN}/assets/up.js`,
    ]);
  });

  it('resolves absolute, mapDeps and relative references, same origin only', () => {
    const text =
      'import("./A-1.js");["assets/B-2.js"];"/assets/C-3.js";"https://evil.test/assets/D-4.js"';
    expect(chunkRefs(text, `${ORIGIN}/assets/entry.js`, ORIGIN).sort()).toEqual([
      `${ORIGIN}/assets/A-1.js`,
      `${ORIGIN}/assets/B-2.js`,
      `${ORIGIN}/assets/C-3.js`,
    ]);
  });
});
