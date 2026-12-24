#!/usr/bin/env node
/**
 * Rename radius check (MYK9-3451), run after a build by `budget:check`.
 *
 * A device downloads a file again when its name changes, and a built file is renamed when any file
 * it names is renamed. This fails a build where one page's change would spread:
 *
 * 1. a built file statically imports the startup file or the route table (the files that name the
 *    pages), so the pages rename each other;
 * 2. editing a page would rename more than MAX_RENAMED_PER_PAGE files;
 * 3. the build stamp is written into a script, so every deploy renames that file.
 *
 * vite-plugins/chunkLayout.ts is what keeps these true.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chunkName } from './check-bundle-budget.js';

/** Measured 2026-12-23: 3 for most pages (the page, the route table, the startup file), 6 at most. */
export const MAX_RENAMED_PER_PAGE = 8;

/** Every built file `source` names: imports, `import()` and Vite's preload list. */
const namedFiles = (source, known) =>
  [...source.matchAll(/["'`](?:\.\/|assets\/scripts\/)([A-Za-z0-9_.-]+\.js)["'`]/g)]
    .map(match => match[1])
    .filter(name => known.has(name));

const staticImports = source =>
  [...source.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)].map(match => match[1]);

const dynamicImports = source =>
  [...source.matchAll(/import\(\s*["'`]\.\/([^"'`]+\.js)["'`]\s*\)/g)].map(match => match[1]);

/**
 * Pure: `chunks` maps a built file name to its source; `entry` is the startup file and `stamps`
 * the build stamp values index.html carries. Returns one message per broken rule.
 */
export function findRenameSpread({ chunks, entry, stamps = [] }, max = MAX_RENAMED_PER_PAGE) {
  const files = [...chunks.keys()];
  const known = new Set(files);
  const routeTables = files.filter(file => chunkName(file) === 'route-table');
  if (!entry || !known.has(entry)) return ['The startup file named by index.html was not found.'];
  if (routeTables.length !== 1) {
    return [`Expected one route-table file, found ${routeTables.length}.`];
  }

  const problems = [];
  const listers = new Set([entry, routeTables[0]]);
  const namedBy = new Map(files.map(file => [file, []]));
  for (const [file, source] of chunks) {
    for (const imported of staticImports(source)) {
      if (listers.has(imported)) {
        problems.push(`${file} statically imports ${imported}, which names the pages.`);
      }
    }
    for (const named of namedFiles(source, known)) {
      if (named !== file) namedBy.get(named).push(file);
    }
    for (const stamp of stamps) {
      if (source.includes(stamp)) {
        problems.push(`${file} carries the build stamp "${stamp}"; it belongs in index.html.`);
      }
    }
  }

  const pages = [...new Set(dynamicImports(chunks.get(routeTables[0])))];
  if (pages.length === 0) problems.push('The route-table file imports no pages.');
  for (const page of pages) {
    const renamed = new Set([page]);
    for (const file of renamed) for (const parent of namedBy.get(file) ?? []) renamed.add(parent);
    if (renamed.size > max) {
      problems.push(
        `Editing ${chunkName(page)} would rename ${renamed.size} files (at most ${max}).`
      );
    }
  }
  return problems;
}

/** Read a built dist/ directory into what findRenameSpread takes. */
export function readBuild(distDir) {
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const scripts = path.join(distDir, 'assets', 'scripts');
  const chunks = new Map(
    fs
      .readdirSync(scripts)
      .filter(file => file.endsWith('.js'))
      .map(file => [file, fs.readFileSync(path.join(scripts, file), 'utf8')])
  );
  const entry = /<script type="module"[^>]*src="\/assets\/scripts\/([^"]+\.js)"/.exec(html)?.[1];
  const meta = /<meta[^>]*name="myk9-build"[^>]*>/.exec(html)?.[0] ?? '';
  const stamps = ['data-time', 'data-sha']
    .map(attribute => new RegExp(`${attribute}="([^"]*)"`).exec(meta)?.[1])
    .filter(Boolean);
  return { chunks, entry, stamps, stamped: meta !== '' };
}

function runCli() {
  const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  const build = readBuild(distDir);
  const problems = findRenameSpread(build);
  if (!build.stamped) problems.push('index.html has no build stamp (meta myk9-build).');
  if (problems.length > 0) {
    console.error('❌ A deploy would rename more than what changed:');
    for (const problem of problems.slice(0, 20)) console.error(`   ${problem}`);
    if (problems.length > 20) console.error(`   ...and ${problems.length - 20} more`);
    process.exit(1);
  }
  console.log('✅ Editing one page renames only a few built files.');
}

// Resolved real paths, so a repo path containing spaces does not break detection.
const invokedPath = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) runCli();
