/**
 * Report-only check for newly unused app files (MYK9-3394).
 *
 * Builds the import graph of apps/myk9show from its two entry points
 * (`start.ts` and `sw-custom.ts`) with the repo's own TypeScript, and lists the
 * app modules neither one reaches, minus the ones already recorded in the
 * committed baseline. Files that tests still import are listed separately.
 * Files that only tooling imports (scripts, configs, `api/`) count as used; what
 * only test setup or a test config loads counts as test-only.
 *
 * It never fails a build: new entries are a prompt to delete the file or to
 * record why it stays. The baseline is one sorted path per line; an entry whose
 * file has since been deleted or is used again is ignored, so cleanup PRs do not
 * have to touch it. `pnpm qa:dead-code:update` prunes it.
 *
 * What it does not see: unused exports inside a used file, a module that is only
 * re-exported by a used barrel, and `import.meta.glob` in app source (unused today).
 */
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const APP = 'apps/myk9show/';
const SRC = `${APP}src/`;
export const APP_ENTRIES: readonly string[] = [`${SRC}start.ts`, `${SRC}sw-custom.ts`];
export const DEFAULT_BASELINE_PATH = 'scripts/qa/dead-code.baseline.json';

/** Dot directories are skipped too: `.claude/worktrees` holds whole repo copies. */
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
]);
const CODE_FILE = /\.[cm]?[tj]sx?$/;
const CONFIG_FILE = /(vite|vitest|playwright)[^/]*config[^/]*\.[cm]?ts$/;
const EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
];

export type DeadCodeScan = {
  /** App modules nothing imports. */
  unreferenced: string[];
  /** App modules only tests import. */
  testOnly: string[];
};

export type DeadCodeBaseline = { version: 1; files: string[] };

export type DeadCodeReport = DeadCodeScan & {
  /** Baseline entries that are no longer unused (deleted, or imported again). */
  stale: string[];
};

const TEST_CONFIG_FILE = /(vitest|playwright)[^/]*config[^/]*\.[cm]?ts$/;

function isTest(file: string): boolean {
  return (
    /\.(test|spec)\.[cm]?[tj]sx?$/.test(file) ||
    /(^|\/)(__tests__|__mocks__)\//.test(file) ||
    file.startsWith(`${SRC}test/`) ||
    file.startsWith('packages/test-utils/')
  );
}

function listFiles(root: string, dir = ''): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
    if (SKIPPED_DIRS.has(entry.name) || (entry.isDirectory() && entry.name.startsWith('.'))) {
      return [];
    }
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(root, path) : [path];
  });
}

function resolveImport(files: ReadonlySet<string>, from: string, specifier: string) {
  const spec = specifier.replace(/\?.*$/, '');
  let base: string;
  if (spec.startsWith('@/')) base = SRC + spec.slice(2);
  else if (spec.startsWith('.')) base = posix.join(posix.dirname(from), spec);
  else if (spec.startsWith('/src/')) base = APP + spec.slice(1);
  else return undefined;
  base = base.replace(/\/$/, '');
  const withoutJs = base.replace(/\.jsx?$/, '');
  return [
    ...EXTENSIONS.map(ext => base + ext),
    ...(withoutJs === base ? [] : [`${withoutJs}.ts`, `${withoutJs}.tsx`]),
  ].find(candidate => files.has(candidate));
}

/** Every module specifier a source file loads, type-only imports included. */
function specifiers(fileName: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const isConfig = CONFIG_FILE.test(fileName);
  const add = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteralLike(node)) found.push(node.text);
  };

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sourceFile);
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        callee === 'require' ||
        /^vi\.(mock|doMock|importActual|importMock)$/.test(callee)
      ) {
        add(node.arguments[0]);
      }
    } else if (
      ts.isNewExpression(node) &&
      node.expression.getText(sourceFile) === 'URL' &&
      node.arguments?.[1]?.getText(sourceFile) === 'import.meta.url'
    ) {
      add(node.arguments[0]);
    } else if (isConfig && ts.isStringLiteralLike(node)) {
      // Config files name entry points and setup files as plain strings.
      found.push(node.text.startsWith('src/') ? `./${node.text}` : node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export function scanDeadCode(root: string): DeadCodeScan {
  const all = listFiles(root);
  const files = new Set(all);
  const missing = APP_ENTRIES.filter(entry => !files.has(entry));
  // Without its entry points every app file would read as unused.
  if (missing.length > 0) throw new Error(`App entry point not found: ${missing.join(', ')}`);

  const code = all.filter(file => CODE_FILE.test(file));
  const edges = new Map(
    code.map(file => [
      file,
      specifiers(file, readFileSync(join(root, file), 'utf8'))
        .map(specifier => resolveImport(files, file, specifier))
        .filter(target => target !== undefined),
    ])
  );

  const reachableFrom = (roots: readonly string[], stopAt?: (file: string) => boolean) => {
    const seen = new Set(roots);
    const queue = [...roots];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      for (const target of edges.get(file) ?? []) {
        if (seen.has(target) || stopAt?.(target)) continue;
        seen.add(target);
        queue.push(target);
      }
    }
    return seen;
  };

  const app = reachableFrom(APP_ENTRIES);
  const isTestRoot = (file: string) => isTest(file) || TEST_CONFIG_FILE.test(file);
  // A build config can name a test setup file; what that loads is not tooling.
  const tooling = reachableFrom(
    code.filter(
      file => !isTestRoot(file) && !file.startsWith(SRC) && !file.startsWith('packages/')
    ),
    isTest
  );
  const tests = reachableFrom(code.filter(isTestRoot));

  const unused = code
    .filter(
      file =>
        file.startsWith(SRC) &&
        /\.tsx?$/.test(file) &&
        !file.endsWith('.d.ts') &&
        !isTest(file) &&
        !app.has(file) &&
        !tooling.has(file)
    )
    .sort();

  return {
    unreferenced: unused.filter(file => !tests.has(file)),
    testOnly: unused.filter(file => tests.has(file)),
  };
}

export function compareToBaseline(scan: DeadCodeScan, baseline: readonly string[]): DeadCodeReport {
  const known = new Set(baseline);
  const unused = new Set([...scan.unreferenced, ...scan.testOnly]);
  return {
    unreferenced: scan.unreferenced.filter(file => !known.has(file)),
    testOnly: scan.testOnly.filter(file => !known.has(file)),
    stale: baseline.filter(file => !unused.has(file)),
  };
}

export function renderReport(report: DeadCodeReport): string {
  const { unreferenced, testOnly, stale } = report;
  const section = (heading: string, list: string[]) =>
    list.length === 0 ? [] : ['', heading, ...list.map(file => `- ${file}`)];
  const lines = [
    `Unused app files: ${unreferenced.length} newly unreferenced, ${testOnly.length} newly test-only`,
    ...section('Newly unreferenced (nothing imports them):', unreferenced),
    ...section('Newly test-only (only tests import them):', testOnly),
  ];
  if (unreferenced.length + testOnly.length > 0) {
    lines.push(
      '',
      'Report only. Delete what is dead; to keep a file, run pnpm qa:dead-code:update and say why in the PR.'
    );
  }
  if (stale.length > 0) {
    lines.push(
      '',
      `${stale.length} baseline entries are no longer unused (optional: pnpm qa:dead-code:update).`
    );
  }
  return `${lines.join('\n')}\n`;
}

export function writeBaseline(path: string, scan: DeadCodeScan) {
  const files = [...scan.unreferenced, ...scan.testOnly].sort();
  const baseline: DeadCodeBaseline = { version: 1, files };
  writeFileSync(path, `${JSON.stringify(baseline, null, 2)}\n`);
}

function argValue(args: string[], name: string) {
  return args.find(arg => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

export function runCli(args: string[] = process.argv.slice(2), cwd = process.cwd()) {
  const root = argValue(args, '--root') ?? cwd;
  const baselinePath = join(root, argValue(args, '--baseline') ?? DEFAULT_BASELINE_PATH);
  const scan = scanDeadCode(root);

  if (args.includes('--update-baseline')) {
    writeBaseline(baselinePath, scan);
    process.stdout.write(
      `Baseline written: ${scan.unreferenced.length + scan.testOnly.length} unused files.\n`
    );
    return;
  }

  const baseline = existsSync(baselinePath)
    ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as DeadCodeBaseline).files
    : [];
  const report = compareToBaseline(scan, baseline);
  const text = renderReport(report);
  process.stdout.write(text);

  // In CI the log is rarely opened, so also annotate the run and its summary.
  const added = [...report.unreferenced, ...report.testOnly];
  if (process.env.GITHUB_ACTIONS && added.length > 0) {
    for (const file of added) {
      process.stdout.write(
        `::warning file=${file}::No app entry point imports this file any more\n`
      );
    }
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
