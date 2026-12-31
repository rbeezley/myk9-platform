#!/usr/bin/env node

/**
 * Bundle Budget Check (Dynamic QA — Phase 6)
 *
 * Enforces size budgets on the INITIAL-LOAD payload — the entry script plus
 * everything index.html eagerly fetches (modulepreload + stylesheet links) —
 * which is what actually gates first-paint performance. Lazy route chunks are
 * not summed into the initial budget (most never co-load); instead a per-chunk
 * ceiling guards against any single chunk ballooning.
 *
 * Why this replaces the previous check-bundle-size.js / check-performance-budgets.js:
 * those keyed off filename regexes like /index-[a-f0-9]+\.js$/, which never
 * matched Vite's mixed-case hashes (e.g. index-BotNwOFe.js), and their CLI guard
 * (`import.meta.url === ` + "`file://${process.argv[1]}`" + `) silently no-ops when the
 * repo path contains spaces ("AI Projects/"). Parsing index.html instead is
 * immune to both: it reads the exact asset URLs the app loads.
 *
 * The service worker's precache manifest (dist/sw-custom.js) is checked too: every
 * first-time visitor, ringside devices on venue wifi included, downloads all of it
 * up front. Two rules keep it lean: a total ceiling, and no non-code file (image,
 * PDF, treemap HTML...) above a per-file ceiling. See MYK9-1356, where an
 * unconditional bundle-visualizer, unused stock photos and registry PDFs had
 * grown it to 39.5 MB.
 *
 * A second guard keeps the PDF renderers off the pages that do not print. A page
 * chunk that statically imports a PDF chunk makes every visitor download and parse
 * it on first navigation (MYK9-1358); only lazy chunks that exist to hold PDF code
 * may import one (see PDF_CHUNK_POLICY).
 *
 * Budgets are RAW (uncompressed) KB, recorded from the current build with modest
 * headroom. RATCHET DOWN ONLY — never raise a budget to make a regression pass;
 * lower it as the bundle shrinks.
 *
 * The build measured must be the app (MYK9-2150). `supabaseClient.ts` throws at module
 * load when VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing. Built without them,
 * that throw is unconditional and the bundler drops the code after it: the startup file
 * came out at 484 KB while production shipped 2,240 KB, and this check passed for weeks on
 * a build with no landing page and no router in it. So a build that still carries the throw
 * fails here, whatever its sizes (see ENV_MISSING_MARKER), and CI builds with placeholder
 * values (the `Build all` step in .github/workflows/ci.yml).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// RAW KB. Baseline measured 2026-11-17 on the MYK9-2140 branch (main 5d50f5992 merged in),
// built WITH the environment (MYK9-2150): initialJs 1157.1 (startup file 524.2), initialCss
// 296.8, maxChunk 1233.7 (the router file, which holds the signed-in app), precache 12544.3.
// initialJs and maxChunk sit about 10% above the baseline, precache at the next whole
// megabyte.
//
// History. MYK9-1357 recorded 1125 / 1345 / 12288 on 2026-10-24 from a build made without
// the environment, which was missing about 1.7 MB of the app (see the header). MYK9-2150
// re-recorded them on the real build of main 913fea591 as 3075 / 2380 / 13312 (measured
// 2796.1 / 2163.2 / 12505.2; production that day: startup file 2,240 KB, initial JS about
// 2,872 KB). MYK9-2140 then moved the signed-in app out of the startup file, which is what
// brought initialJs and maxChunk down to the figures below. The total is unchanged, so the
// precache ceiling stays. Ratchet down only.
// PER-PR HEADROOM (MYK9-3166). The precache ceiling used to be one number that every PR with a
// new screen raised, so parallel PRs all edited the same line (and the figure pinned in the test)
// and each merge forced the others to resolve a conflict, re-review and re-override. Now the
// ceiling is PRECACHE_BASE_KB plus the sum of the allowance files in bundle-allowances/. A PR that
// needs room adds ONE new file there, named for its issue (bundle-allowances/MYK9-1234.json:
// {"issue":"MYK9-1234","kb":8,"reason":"why this cannot shrink"}), and never touches a shared line,
// so two PRs cannot conflict. Rules: kb is a positive number up to MAX_ALLOWANCE_KB, the file name
// matches the issue, the reason is written out, and the sum stays within MAX_ALLOWANCE_TOTAL_KB.
// When the sum reaches the cap, a PR folds the allowances into PRECACHE_BASE_KB (deleting the files)
// after trying to shrink the bundle. RATCHET DOWN ONLY applies to the base, and to the allowances.
// MYK9-3396 (2026-12-23): 12612 plus the 384.2 KB of allowances then on file. No room added.
// MYK9-3721 (2026-12-29): the allowances reached the 400 KB cap, so they were folded in: 12996.2
// plus the 400 KB then on file. No room added.
export const PRECACHE_BASE_KB = 13396.2;
export const MAX_ALLOWANCE_KB = 64;
export const MAX_ALLOWANCE_TOTAL_KB = 400;
export const PRECACHE_ALLOWANCE_DIR = path.join(__dirname, 'bundle-allowances');

/**
 * Read the allowance files. Never throws (vite.config.ts imports this module, and a throw would
 * break the build instead of naming the bad file): a file that breaks a rule is left out of the
 * total and listed in `problems`, which the CLI turns into a failure and a unit test pins empty.
 */
export function readPrecacheAllowances(dir = PRECACHE_ALLOWANCE_DIR) {
  const entries = [];
  const problems = [];
  let names = [];
  try {
    names = fs
      .readdirSync(dir)
      .filter(name => name.endsWith('.json'))
      .sort();
  } catch {
    return { entries, problems, totalKb: 0 };
  }
  for (const name of names) {
    const issueFromName = name.slice(0, -'.json'.length);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      problems.push(`${name}: not valid JSON`);
      continue;
    }
    const { issue, kb, reason } = parsed ?? {};
    if (!/^MYK9-\d+$/.test(issueFromName) || issue !== issueFromName) {
      problems.push(`${name}: file name and "issue" must both be the same MYK9-<n>`);
    } else if (typeof kb !== 'number' || !Number.isFinite(kb) || kb <= 0 || kb > MAX_ALLOWANCE_KB) {
      problems.push(`${name}: "kb" must be a number above 0 and at most ${MAX_ALLOWANCE_KB}`);
    } else if (typeof reason !== 'string' || reason.trim().length < 10) {
      problems.push(`${name}: "reason" must say why this cannot shrink`);
    } else {
      entries.push({ issue, kb, reason });
    }
  }
  const totalKb = entries.reduce((sum, e) => sum + e.kb, 0);
  if (totalKb > MAX_ALLOWANCE_TOTAL_KB) {
    problems.push(
      `allowances total ${totalKb} KB, over ${MAX_ALLOWANCE_TOTAL_KB} KB: fold them into PRECACHE_BASE_KB (or shrink the bundle)`
    );
  }
  return { entries, problems, totalKb };
}

const ALLOWANCES = readPrecacheAllowances();

export const BUDGETS = {
  initialJsKb: 820, // entry + eager (modulepreload) vendor chunks; MYK9-3455 measured 742 (was 938.9) with react-dom/server out of the React chunk
  initialCssKb: 325, // stylesheets linked from index.html
  maxChunkKb: 1345, // ceiling for any single JS chunk (today react-pdf, 1222.8 KB; router 1109.6 KB)
  // The router file holds the signed-in shell every signed-in page loads. It has its own ceiling,
  // because it is no longer the largest chunk and `maxChunkKb` alone would let 120 KB (framer-motion,
  // MYK9-2586) come back unnoticed. About 10% above 1109.6 KB.
  // MYK9-3055: the one show catalogue (about 26 rows and their search aliases) lives in the shell's
  // launcher, so it ships in this chunk; it measured 1254.5 KB against main's 1213.3 KB. Raised to
  // about 1.2% above that.
  // MYK9-3230: the live-channel backoff (about 1 KB) lives in the shell; raised 2 KB for it.
  // MYK9-3201: the support thread (AskQ help in the shell) gained the private-note choice and
  // styling (about 0.6 KB); raised 2 KB for it.
  // MYK9-3243: the sign-in cache rule (about 0.2 KB) sat on a chunk already 0.1 KB from this ceiling;
  // raised 2 KB, the same step as the two entries above.
  // MYK9-3254: the Needs Attention tab count (label store, tab badge) lives in the shell; the chunk
  // measured 1276.2 KB on CI against 1276. Raised 2 KB, the same step as the entries above.
  // MYK9-3267: the notification monitor (in the shell) looks up its watched classes and rereads a
  // show when a class newly holds a watched dog (about 1.2 KB); it measured 1276.6 against 1276, so
  // raised 2 KB, the same step as the entries above.
  // MYK9-3254 + MYK9-3267 together: both land in the same chunk, so the combined ceiling is one more
  // 2 KB step so neither PR trips the other's check.
  // MYK9-3255: My Tools in the Show tools menu (favorites store, strip, star buttons, Alt+S) is
  // part of the always-mounted command palette; the chunk measured 1287.4 KB on CI against 1280.
  // Raised 10 KB (8 KB for this feature plus one 2 KB step).
  // MYK9-3314/3316 + MYK9-3254 (workbench polish batch, 2026-12-21): the launcher's show-name line
  // and the shell's attention count publisher land in this chunk; CI measured 1291.3 KB against
  // 1290 with the launcher alone. Raised 10 KB once for the batch so its PRs do not trip each other.
  // MYK9-3356: the Cancelled badge and labels on the club page and the cancelled-show submit
  // block live in this chunk; CI measured 1300.2 KB against 1300. Raised 2 KB, the same step as above.
  // MYK9-3359: the launcher, Message Center and Ask Q load on demand (deferredShellPanels.tsx);
  // measured 1154, ratcheted to 1210 so about 56 KB of room remains.
  routerChunkKb: 1210,
  // Everything the service worker fetches on first visit; MYK9-2585 measured 12322.1 (was 12675.3)
  // with the site-admin pages cached on first use. MYK9-3064: main measured 12543.5, 0.5 KB under,
  // so any new screen tripped it. The club waiver screens and their library load on first use
  // (ON_DEMAND_CHUNKS, about 14 KB kept out); what stays is the clone copy and offline warning in
  // the show wizard and the hooks in Entry Management and Show details, measured 12547.6.
  // Raised to 12552 with the coordinator's agreement, rather than cutting unrelated code.
  // 2026-12-16 MYK9-3070: the 7-day draw rule (one shared helper, the Edit Show check, the publish line)
  // measured 12552.7; raised to 12560 with the coordinator's agreement so the next small PR keeps room.
  // 2026-12-16 MYK9-3126: the AKC standing rule text printed in all eight premium styles measured 12562.4;
  // raised to 12568 (the rules are app text, not code that can shrink).
  // 2026-12-16 MYK9-3147: the Waitlist panel's entry-access states (closed, not yet open, day over)
  // measured 12568.6; raised to 12576, the wording is app text on an existing screen.
  // 2026-12-16 MYK9-3128: the venue profile resolver (editor on demand) measured 12574 on top of MYK9-3147;
  // the ceiling stays 12576.
  // 2026-12-16 MYK9-3149: Apply to all trials names its copy scope (picks, else entered) and the
  // added cost; measured 12568.3, raised to 12576 (small user-facing logic, not shrinkable).
  // 2026-12-16 MYK9-3139: the offline class change (one saved write, capacity count, destination pull)
  // measured 12569.5 on the first build; raised with MYK9-3147 and MYK9-3128 to 12584 together.
  // 2026-12-16 MYK9-3130: the device's placement rule and the reconnect comparison
  // (one shared read path, no new screen) added about 24 more on top; raised to 12600.
  // MYK9-3130 on top of main's 12584 (+24 over the old 12576 baseline): raised to 12608.
  // 2026-12-17 MYK9-3150: three more rows and their search aliases in the show catalogue (app text in
  // the shell's launcher) added about 2 KB on top of 12608; raised to 12612.
  precacheTotalKb: PRECACHE_BASE_KB + ALLOWANCES.totalKb, // base plus bundle-allowances/*.json (MYK9-3166)
  precacheNonCodeFileKb: 1024, // any precached file that is not .js/.css (MYK9-1356)
};

/**
 * The text of the throw in src/services/database/supabaseClient.ts. In a build made with
 * the environment the bundler removes that throw (its condition is a constant false), so
 * the text is in no chunk. In a build made without it, the throw stays and the code after
 * it is gone. A chunk carrying this text therefore means the build is not the app.
 * `check-bundle-budget.test.ts` fails if supabaseClient.ts stops using this wording.
 */
export const ENV_MISSING_MARKER = 'Missing environment variable: VITE_';

/**
 * React's HTML renderer (`react-dom/server`, about 200 KB) keeps this export name in a built file.
 * Only reports, labels, the setup sheet and the packets use it, so no file every visitor loads at
 * startup, the signed-in shell, or anything either statically imports may carry it (MYK9-3455;
 * vite-plugins/chunkLayout.ts).
 */
export const SERVER_RENDER_MARKER = 'renderToStaticMarkup';

/**
 * The signed-in shell: the files every visit downloads that index.html does not name. Both are
 * named by vite-plugins/chunkLayout.ts; the route table imports the router, not the reverse.
 */
export const SHELL_CHUNKS = ['router', 'route-table'];

/**
 * Chunks the service worker does NOT download on a first visit (MYK9-2585): the site-admin pages.
 * They are in its manifest, but `splitManifest` in sw-custom.ts keeps them out of the precache; a
 * `CacheFirst` route stores them the first time a page loads them. Site admins work online, so a
 * phone that only ever opens ringside pages never downloads them and nobody loses anything
 * offline. The budget counts the precache without them, and fails if a listed name no longer
 * exists (a rename would silently put the chunk back into the first download).
 *
 * The PDF libraries are NOT listed, on purpose. Three Codex rounds on PR 5088 showed that keeping
 * them out of the first download needs a warm-up that survives updates, first visits and role
 * gaps, and a miss costs a secretary or judge their printing at the show. Richard chose to keep
 * them precached (2026-12-10). Do not add react-pdf, pdf-lib, jsPDF or html2canvas here.
 */
export const ON_DEMAND_CHUNKS = [
  'AdminDashboard',
  'PayoutLedgerPage',
  'SupportInboxPage',
  'TemplateManagementPage',
  'PermissionManagementPage',
  'RoleEditPage',
  'CreateRolePage',
  'CloneRolePage',
  'DataLifecycleManagement',
  'SystemHealthPage',
  'JudgeAnalyticsPage',
  'UserManagementPage',
  'RoleRequestsPage',
  'OnboardingInboxPage',
  'admin-help',
  // MYK9-3064: the club waivers card (Edit show) and the secretary's waivers on file (Entry
  // Management), and the library code they and a cloned show's waiver copy share. All work only
  // online, so a first visit need not download them (components/common/onDemandOnline.tsx).
  'ClubWaiversCard',
  'EnrollmentWaiversSection',
  'clubWaiverLibrary',
  // MYK9-3128: the club's venue profiles editor (Club > Premium tab); online-only.
  'VenueProfilesSection',
];

/**
 * A "PDF chunk" is a built JS chunk containing one of these case-sensitive
 * markers. Both survive minification: `yoga` is react-pdf's layout engine
 * (identifiers such as yogaNode), `fontkit` is the instance check in pdf-lib's
 * "no `fontkit` instance was found" error, and `jsPDF PubSub` is a string inside jsPDF
 * itself (MYK9-2582: a ~400 KB chunk of it rode along on Reports, Show Desk and Results
 * for weeks because nothing here looked for it; it is in exactly one built chunk). Verified on the built chunks in
 * dist/assets/scripts; a marker that stops matching shows as a guard that
 * finds no PDF chunks, which the CLI prints.
 */
export const PDF_CHUNK_MARKERS = [
  { kind: 'react-pdf', marker: 'yoga' },
  { kind: 'pdf-lib', marker: 'fontkit' },
  { kind: 'jspdf', marker: 'jsPDF PubSub' },
];

/**
 * Who may statically import a PDF chunk. Everything else (every page, panel and
 * shared chunk) must reach PDF code through a dynamic import() at the user
 * action. Chunk names are the emitted file name without its 8-character hash.
 * A new lazy PDF module fails this guard until it is listed here on purpose.
 */
export const PDF_CHUNK_POLICY = {
  lazyChunkNames: [
    /^[A-Za-z]+EntryBlankDocument$/, // loaded by EntryBlankDownloadControl on click
    /^pdfFonts$/, // font registration the entry-blank documents import
    /^PageMatchedEntryBlank$/, // shared by the Poster and Magazine entry-blank documents
    /^LaterPageLabel$/, // later-page heading the entry-blank documents share (MYK9-3486)
    /^parkArt$/, // Field Guide drawings, shared by its entry blank and premium cover (both lazy)
    /^MonogramPdfParts$/, // Monogram mark: its entry blank and the premium chunks, all lazy
    /^HeritagePdfParts$/, // Heritage crest: its entry blank and the premium chunks, all lazy
    /^publishExperience$/, // premium publish (MYK9-844), dynamic
    /^PremiumPdfDownloadLink$/, // premium editor PDF buttons, React.lazy
    /^(AKC|UKC)PremiumTemplate$/, // templates shared by the two premium chunks above
    /^publishPremium$/, // premium render (MYK9-2215): shared by the two premium chunks above, never static
    /^mergeReportPdfs$/, // show desk merged-sheet preview, dynamic
    /^buildJudgePacketPdf$/, // before-trial packet (MYK9-1924), dynamic from useTrialPacketPdfs
    /^buildJudgeReviewPdf$/, // judge review packet (MYK9-1924 phase 2a), dynamic from JudgeReviewPanelBody
    /^buildJudgeRecordPdf$/, // judge's record (MYK9-1924 phase 2b), dynamic from JudgeRecordPanelBody
    /^buildAfterShowPackets$/, // after-show packet (MYK9-1924 phase 2a), dynamic from AfterShowPanelBody
    /^packetFooter$/, // footer stamped on every packet page; shared by the three packet builders above
    /^renderJudgeReviewPdf$/, // judge review page drawing, shared by buildJudgeReviewPdf and buildJudgeRecordPdf (both dynamic)
    /^renderPacketPdf$/, // the app's jsPDF binding of the emergency packet renderer (MYK9-2582), dynamic
    /^pdfForm$/, // AcroForm filler: shared by officialPdfDownload and the Reports route
    /^akcScentWorkCertificationPage$/, // certification page builder, shared by Reports and the after-show packet
    /^akcScentWorkEntryForm$/, // AKC entry form builder, shared by Reports and the premium's entry form (MYK9-1952); both reach it only through lazy PDF chunks
    /^officialPdfDownload$/, // Reports page official PDFs, dynamic
    /^akcScentWorkScoreSheet$/, // AKC half sheet drawing (MYK9-3818), dynamic from akcHalfSheet
    /^ascaScentDetectionTrialForms$/, // drawn ASCA forms (MYK9-3683), dynamic from officialPdfReports
    /^drawnForm$/, // page drawing shared by the drawn ASCA and UKC forms, reached only through them
    /^ukcNosework(JudgesBook|ScoreSheet)$/, // drawn UKC forms (MYK9-3829), dynamic from officialPdfReports
    /^winAnsiText$/, // text encoder shared by the drawn forms and the AcroForm filler
  ],
  // Known route-level static imports that are still open. RATCHET DOWN ONLY.
  // The Reports route imports the pdf-lib form builders directly in
  // useAKCOfficialPdfAction. Its chunk is emitted as `ReportsPage` (it was `index` before the
  // after-show packet, MYK9-1924 phase 2a, moved shared form code into its own chunks); still
  // the one edge, not a new one.
  tolerated: [{ chunkName: 'ReportsPage', kind: 'pdf-lib', max: 1 }],
};

const CODE_EXTENSIONS = new Set(['.js', '.css']);

const toKb = bytes => Math.round((bytes / 1024) * 10) / 10;

/** Walk a directory recursively, returning absolute file paths. */
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** The emitted chunk name: `ShowDetailsPage-hFmFCtUs.js` -> `ShowDetailsPage`. */
export function chunkName(file) {
  const base = path.basename(file);
  return base.replace(/-[A-Za-z0-9_-]{8}\.js$/, '');
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches a static import or re-export of `file` in a built chunk, never `import("./x.js")`. */
const staticImportOf = file =>
  new RegExp(`(?:from|import)\\s*(["'])\\./${escapeRegExp(path.basename(file))}\\1`);

/**
 * Pure: given `{ file, source }` chunks, return every static import of a PDF
 * chunk as `{ importer, imported, kind }`. A static import is `from"./x.js"`,
 * `from './x.js'` or a bare `import"./x.js"`, with either quote; the dynamic
 * `import("./x.js")` has a `(` before the specifier and never matches.
 */
export function findPdfStaticImports(chunks) {
  const pdfChunks = chunks.flatMap(chunk =>
    PDF_CHUNK_MARKERS.filter(({ marker }) => chunk.source.includes(marker)).map(({ kind }) => ({
      file: chunk.file,
      kind,
    }))
  );
  const edges = [];
  for (const pdf of pdfChunks) {
    const specifier = staticImportOf(pdf.file);
    for (const chunk of chunks) {
      if (chunk.file === pdf.file) continue;
      if (specifier.test(chunk.source)) {
        edges.push({ importer: chunk.file, imported: pdf.file, kind: pdf.kind });
      }
    }
  }
  return edges;
}

/**
 * Pure: every static import of an on-demand chunk from a chunk that is precached. The worker
 * leaves on-demand chunks out of the first download, so such an import makes the precached
 * chunk fail to load offline. Seen in MYK9-3359: merging small chunks moved shared code into
 * `clubWaiverLibrary`, and the Actions menu stopped opening without a connection.
 */
export function findOnDemandStaticImports(chunks, names = ON_DEMAND_CHUNKS) {
  const onDemand = chunks.filter(chunk => names.includes(chunkName(chunk.file)));
  const precached = chunks.filter(chunk => !names.includes(chunkName(chunk.file)));
  return onDemand.flatMap(target => {
    const specifier = staticImportOf(target.file);
    return precached
      .filter(chunk => specifier.test(chunk.source))
      .map(chunk => ({ importer: chunk.file, imported: target.file }));
  });
}

/** Pure: the static PDF imports that policy does not allow, as violations. */
export function evaluatePdfChunkImports(edges, policy = PDF_CHUNK_POLICY) {
  const unlisted = edges.filter(
    edge => !policy.lazyChunkNames.some(pattern => pattern.test(chunkName(edge.importer)))
  );
  const violations = [];
  for (const rule of policy.tolerated) {
    const matching = unlisted.filter(
      edge => chunkName(edge.importer) === rule.chunkName && edge.kind === rule.kind
    );
    if (matching.length > rule.max) violations.push(...matching);
  }
  const toleratedKeys = new Set(policy.tolerated.map(rule => `${rule.chunkName}|${rule.kind}`));
  for (const edge of unlisted) {
    if (!toleratedKeys.has(`${chunkName(edge.importer)}|${edge.kind}`)) violations.push(edge);
  }
  return violations.map(edge => ({
    metric: 'PDF renderer chunk imported statically',
    actual: 1,
    budget: 0,
    file: edge.importer,
    imported: edge.imported,
    message: `${edge.importer} statically imports the ${edge.kind} chunk ${edge.imported}. Load it with import() at the user action instead.`,
  }));
}

/**
 * Pure: `roots` plus every chunk they statically import, however far down. This is what the
 * browser downloads to run them, including shared chunks index.html never names.
 */
export function staticImportClosure(roots, chunks) {
  const reached = new Set(roots);
  // A Set visits entries added while iterating, so this walks the whole graph.
  for (const file of reached) {
    const source = chunks.find(chunk => chunk.file === file)?.source;
    if (source === undefined) continue;
    for (const chunk of chunks) {
      if (!reached.has(chunk.file) && staticImportOf(chunk.file).test(source)) {
        reached.add(chunk.file);
      }
    }
  }
  return [...reached];
}

/**
 * Extract the precached URLs from the (minified) service worker source. Workbox
 * injects the manifest as JSON-style `"url":"<path>"` pairs; any `?__WB_REVISION__`
 * query is dropped so the path maps back onto a file in dist. Pure.
 */
export function parsePrecacheUrls(swSource) {
  const urls = [...swSource.matchAll(/"url":"([^"]+)"/g)].map(m =>
    m[1].replace(/^\//, '').replace(/\?.*$/, '')
  );
  return [...new Set(urls)];
}

/** Stat the precached files under distDir. Files absent from dist are skipped. */
function measurePrecache(distDir, urls) {
  const files = urls
    .filter(rel => fs.existsSync(path.join(distDir, rel)))
    .map(rel => ({ file: rel, kb: toKb(fs.statSync(path.join(distDir, rel)).size) }));
  const nonCode = files
    .filter(f => !CODE_EXTENSIONS.has(path.extname(f.file).toLowerCase()))
    .sort((a, b) => b.kb - a.kb);
  return {
    precacheFileCount: files.length,
    precacheTotalKb: Math.round(files.reduce((sum, f) => sum + f.kb, 0) * 10) / 10,
    largestNonCodePrecached: nonCode[0] ?? { file: '(none)', kb: 0 },
  };
}

/**
 * Read dist/index.html + dist files and return the size facts the budget cares
 * about. Pure-ish (only reads the filesystem); the comparison lives in
 * evaluateBudgets so it can be unit-tested without a real build.
 */
export function collectBundleStats(distDir) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`No index.html in ${distDir}. Run the build first.`);
  }
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m =>
    m[1].replace(/^\//, '')
  );
  const sizeKb = rel => toKb(fs.statSync(path.join(distDir, rel)).size);

  const initialJs = refs.filter(f => f.endsWith('.js'));
  const initialCss = refs.filter(f => f.endsWith('.css'));

  const allChunks = walk(distDir)
    .filter(f => f.endsWith('.js'))
    .map(f => ({ file: path.relative(distDir, f), kb: toKb(fs.statSync(f).size) }))
    .sort((a, b) => b.kb - a.kb);

  const scriptsDir = path.join(distDir, 'assets', 'scripts');
  const scriptChunks = fs.existsSync(scriptsDir)
    ? walk(scriptsDir)
        .filter(f => f.endsWith('.js'))
        .map(f => ({
          file: path.relative(distDir, f).split(path.sep).join('/'),
          source: fs.readFileSync(f, 'utf8'),
        }))
    : [];
  const pdfChunkFiles = scriptChunks
    .filter(chunk => PDF_CHUNK_MARKERS.some(({ marker }) => chunk.source.includes(marker)))
    .map(chunk => chunk.file);

  const swPath = path.join(distDir, 'sw-custom.js');
  const precachedUrls = fs.existsSync(swPath)
    ? parsePrecacheUrls(fs.readFileSync(swPath, 'utf8'))
    : [];
  const precache = fs.existsSync(swPath)
    ? {
        precacheManifestFound: true,
        // What a first visit downloads: the manifest without the on-demand chunks (sw-custom.ts).
        ...measurePrecache(
          distDir,
          precachedUrls.filter(url => !ON_DEMAND_CHUNKS.includes(chunkName(url)))
        ),
      }
    : { precacheManifestFound: false };
  const builtNames = new Set(scriptChunks.map(chunk => chunkName(chunk.file)));
  const onDemandMissing = ON_DEMAND_CHUNKS.filter(name => !builtNames.has(name));

  const routerChunk = allChunks.find(c => /(^|[\\/])router-[^\\/]*\.js$/.test(c.file)) ?? null;
  const shellFiles = SHELL_CHUNKS.map(name => ({
    name,
    file: scriptChunks.find(chunk => path.basename(chunk.file).startsWith(`${name}-`))?.file,
  }));
  const startupFiles = staticImportClosure(
    [...initialJs, ...shellFiles.flatMap(shell => shell.file ?? [])],
    scriptChunks
  );

  return {
    shellChunksMissing: shellFiles.filter(shell => !shell.file).map(shell => shell.name),
    serverRenderStartupFiles: scriptChunks
      .filter(chunk => startupFiles.includes(chunk.file))
      .filter(chunk => chunk.source.includes(SERVER_RENDER_MARKER))
      .map(chunk => chunk.file),
    builtWithoutEnvironmentFiles: scriptChunks
      .filter(chunk => chunk.source.includes(ENV_MISSING_MARKER))
      .map(chunk => chunk.file),
    pdfChunkFiles,
    pdfStaticImports: findPdfStaticImports(scriptChunks),
    onDemandStaticImports: findOnDemandStaticImports(scriptChunks),
    onDemandMissing,
    ...precache,
    initialJsKb: Math.round(initialJs.reduce((s, f) => s + sizeKb(f), 0) * 10) / 10,
    initialCssKb: Math.round(initialCss.reduce((s, f) => s + sizeKb(f), 0) * 10) / 10,
    initialJsFiles: initialJs.map(f => ({ file: f, kb: sizeKb(f) })),
    initialCssFiles: initialCss.map(f => ({ file: f, kb: sizeKb(f) })),
    largestChunk: allChunks[0] ?? { file: '(none)', kb: 0 },
    routerChunk,
    chunkCount: allChunks.length,
  };
}

/**
 * Pure comparison: given collected stats and budgets, return the list of
 * violations (empty = within budget). Unit-tested directly.
 */
export function evaluateBudgets(stats, budgets = BUDGETS) {
  const violations = [];
  // First, because every size below is meaningless for a build that is not the app.
  for (const file of stats.builtWithoutEnvironmentFiles ?? []) {
    violations.push({
      metric: 'Build made without the environment',
      actual: 1,
      budget: 0,
      file,
      message: `${file} carries the "${ENV_MISSING_MARKER}…" throw: the build was made without VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY, so the code after that throw is missing and these sizes are not the app's. Build with both set (placeholder values will do).`,
    });
  }
  if (stats.initialJsKb > budgets.initialJsKb) {
    violations.push({
      metric: 'Initial JS',
      actual: stats.initialJsKb,
      budget: budgets.initialJsKb,
    });
  }
  if (stats.initialCssKb > budgets.initialCssKb) {
    violations.push({
      metric: 'Initial CSS',
      actual: stats.initialCssKb,
      budget: budgets.initialCssKb,
    });
  }
  if (stats.largestChunk.kb > budgets.maxChunkKb) {
    violations.push({
      metric: `Largest chunk (${stats.largestChunk.file})`,
      actual: stats.largestChunk.kb,
      budget: budgets.maxChunkKb,
    });
  }
  // `routerChunk` is null when a build was collected but no router file was found: fail rather than
  // pass vacuously. Stats without the field (unit tests of other rules) skip the check.
  if (stats.routerChunk === null) {
    violations.push({ metric: 'Router chunk (router-*.js) not found', actual: 0, budget: 1 });
  } else if (stats.routerChunk && stats.routerChunk.kb > budgets.routerChunkKb) {
    violations.push({
      metric: `Router chunk (${stats.routerChunk.file})`,
      actual: stats.routerChunk.kb,
      budget: budgets.routerChunkKb,
    });
  }
  for (const name of stats.shellChunksMissing ?? []) {
    violations.push({
      metric: 'Shell chunk not found',
      actual: 0,
      budget: 1,
      file: name,
      message: `No built chunk is named ${name}, so the startup rules cannot see what it imports. Update SHELL_CHUNKS with vite-plugins/chunkLayout.ts.`,
    });
  }
  for (const file of stats.serverRenderStartupFiles ?? []) {
    violations.push({
      metric: 'HTML renderer in a startup file',
      actual: 1,
      budget: 0,
      file,
      message: `${file} carries react-dom/server, which only reports and printing need. Keep it out of the vendor rule in vite-plugins/chunkLayout.ts and import it only from pages that load on demand.`,
    });
  }
  violations.push(...evaluatePdfChunkImports(stats.pdfStaticImports ?? []));
  for (const { importer, imported } of stats.onDemandStaticImports ?? []) {
    violations.push({
      metric: 'Precached chunk imports an on-demand chunk',
      actual: 1,
      budget: 0,
      file: importer,
      imported,
      message: `${importer} statically imports ${imported}, which is not downloaded up front, so it would fail to load offline.`,
    });
  }
  // Precache rules apply only when the stats carry precache facts, so a unit
  // test (or caller) with plain initial-load stats is unaffected.
  if (
    typeof stats.precacheTotalKb === 'number' &&
    stats.precacheTotalKb > budgets.precacheTotalKb
  ) {
    violations.push({
      metric: 'Precache total',
      actual: stats.precacheTotalKb,
      budget: budgets.precacheTotalKb,
    });
  }
  for (const name of stats.onDemandMissing ?? []) {
    violations.push({
      metric: 'On-demand chunk not found in the build',
      actual: 0,
      budget: 1,
      file: name,
      message: `No built chunk is named ${name}. It was renamed or removed, so the ignore pattern no longer holds anything back. Update ON_DEMAND_CHUNKS.`,
    });
  }
  const heavy = stats.largestNonCodePrecached;
  if (heavy && heavy.kb > budgets.precacheNonCodeFileKb) {
    violations.push({
      metric: `Largest non-code precached file (${heavy.file})`,
      actual: heavy.kb,
      budget: budgets.precacheNonCodeFileKb,
      file: heavy.file,
    });
  }
  return violations;
}

function runCli() {
  const distDir = path.resolve(__dirname, '..', 'dist');
  let stats;
  try {
    stats = collectBundleStats(distDir);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }

  console.log('📦 Bundle budget check (initial-load payload)\n');
  console.log(
    `   Environment:  ${
      stats.builtWithoutEnvironmentFiles.length === 0
        ? 'present (no chunk carries the missing-variable throw)'
        : `MISSING (${stats.builtWithoutEnvironmentFiles.join(', ')})`
    }`
  );
  console.log(`   Initial JS:   ${stats.initialJsKb} KB / ${BUDGETS.initialJsKb} KB`);
  for (const f of stats.initialJsFiles)
    console.log(`      ${String(f.kb).padStart(8)} KB  ${f.file}`);
  console.log(`   Initial CSS:  ${stats.initialCssKb} KB / ${BUDGETS.initialCssKb} KB`);
  console.log(
    `   Largest chunk: ${stats.largestChunk.kb} KB / ${BUDGETS.maxChunkKb} KB  (${stats.largestChunk.file})`
  );
  console.log(
    `   Router chunk: ${stats.routerChunk?.kb ?? '(missing)'} KB / ${BUDGETS.routerChunkKb} KB`
  );
  console.log(`   Chunk count:  ${stats.chunkCount}`);
  console.log(`   PDF chunks:   ${stats.pdfChunkFiles.join(', ') || '(none found)'}`);
  for (const e of stats.pdfStaticImports)
    console.log(`      static import: ${e.importer} -> ${e.imported} (${e.kind})`);
  if (stats.precacheManifestFound) {
    console.log(
      `   Precache:     ${stats.precacheTotalKb} KB / ${BUDGETS.precacheTotalKb} KB  (${stats.precacheFileCount} files)`
    );
    console.log(
      `   Largest non-code precached: ${stats.largestNonCodePrecached.kb} KB / ${BUDGETS.precacheNonCodeFileKb} KB  (${stats.largestNonCodePrecached.file})\n`
    );
  } else {
    console.error(
      '\n❌ No dist/sw-custom.js: cannot check the precache manifest. Run the build first.'
    );
    process.exit(1);
  }

  const violations = evaluateBudgets(stats);
  for (const problem of ALLOWANCES.problems) {
    violations.push({ message: `bundle-allowances/${problem}` });
  }
  if (violations.length > 0) {
    console.error('❌ Bundle budget exceeded:');
    for (const v of violations) {
      console.error(
        v.message
          ? `   ${v.message}`
          : `   ${v.metric}: ${v.actual} KB exceeds ${v.budget} KB budget`
      );
    }
    console.error('\nReduce the bundle, or — only if the growth is justified — add ONE file');
    console.error('scripts/bundle-allowances/MYK9-<n>.json (see PRECACHE_BASE_KB) for your issue;');
    console.error('never edit the shared base number in a feature PR.');
    process.exit(1);
  }
  console.log('✅ All bundle budgets satisfied.');
}

// Run only when executed directly. Compare resolved real paths (not a hand-built
// file:// URL) so a repo path containing spaces does not break detection.
const invokedPath = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  runCli();
}
