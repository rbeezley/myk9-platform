import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  BUDGETS,
  ENV_MISSING_MARKER,
  MAX_ALLOWANCE_KB,
  MAX_ALLOWANCE_TOTAL_KB,
  PRECACHE_ALLOWANCE_DIR,
  PRECACHE_BASE_KB,
  readPrecacheAllowances,
  ON_DEMAND_CHUNKS,
  PDF_CHUNK_POLICY,
  SERVER_RENDER_MARKER,
  chunkName,
  evaluateBudgets,
  evaluatePdfChunkImports,
  collectBundleStats,
  findOnDemandStaticImports,
  findPdfStaticImports,
  parsePrecacheUrls,
} from '../../../scripts/check-bundle-budget.js';

describe('check-bundle-budget — evaluateBudgets', () => {
  const within = {
    initialJsKb: 700,
    initialCssKb: 290,
    largestChunk: { file: 'vendor.js', kb: 1200 },
  };

  it('reports no violations when every metric is within budget', () => {
    expect(evaluateBudgets(within, BUDGETS)).toEqual([]);
  });

  it('treats a value exactly at the budget as passing (strictly-greater gate)', () => {
    const atLimit = {
      initialJsKb: BUDGETS.initialJsKb,
      initialCssKb: BUDGETS.initialCssKb,
      largestChunk: { file: 'v.js', kb: BUDGETS.maxChunkKb },
    };
    expect(evaluateBudgets(atLimit, BUDGETS)).toEqual([]);
  });

  it('flags an over-budget initial JS payload', () => {
    const v = evaluateBudgets({ ...within, initialJsKb: BUDGETS.initialJsKb + 1 }, BUDGETS);
    expect(v).toHaveLength(1);
    expect(v[0].metric).toBe('Initial JS');
    expect(v[0].actual).toBe(BUDGETS.initialJsKb + 1);
  });

  it('flags over-budget initial CSS', () => {
    const v = evaluateBudgets({ ...within, initialCssKb: BUDGETS.initialCssKb + 1 }, BUDGETS);
    expect(v.map(x => x.metric)).toContain('Initial CSS');
  });

  it('flags a single chunk exceeding the ceiling and names the file', () => {
    const v = evaluateBudgets(
      { ...within, largestChunk: { file: 'huge-abc.js', kb: BUDGETS.maxChunkKb + 50 } },
      BUDGETS
    );
    expect(v).toHaveLength(1);
    expect(v[0].metric).toContain('huge-abc.js');
  });

  // MYK9-2586: the router file is no longer the largest chunk, so it has its own ceiling; framer-motion
  // (about 120 KB) coming back into the shell must fail here.
  it('flags a router chunk over its own ceiling even when it is not the largest chunk', () => {
    const v = evaluateBudgets(
      {
        ...within,
        routerChunk: { file: 'assets/scripts/router-Ab1.js', kb: BUDGETS.routerChunkKb + 10 },
      },
      BUDGETS
    );
    expect(v).toHaveLength(1);
    expect(v[0].metric).toContain('router-Ab1.js');
  });

  it('fails rather than passes when a collected build has no router chunk', () => {
    const v = evaluateBudgets({ ...within, routerChunk: null }, BUDGETS);
    expect(v.map(x => x.metric)).toContain('Router chunk (router-*.js) not found');
  });

  it('accepts a router chunk within its ceiling', () => {
    const v = evaluateBudgets(
      { ...within, routerChunk: { file: 'assets/scripts/router-Ab1.js', kb: 1109.6 } },
      BUDGETS
    );
    expect(v).toEqual([]);
  });

  it('reports every violation when multiple metrics blow the budget', () => {
    const v = evaluateBudgets(
      {
        initialJsKb: BUDGETS.initialJsKb + 100,
        initialCssKb: BUDGETS.initialCssKb + 100,
        largestChunk: { file: 'x.js', kb: BUDGETS.maxChunkKb + 100 },
      },
      BUDGETS
    );
    expect(v).toHaveLength(3);
  });
});

describe('check-bundle-budget — collectBundleStats', () => {
  let distDir: string;

  beforeAll(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-'));
    fs.mkdirSync(path.join(distDir, 'assets/scripts'), { recursive: true });
    fs.mkdirSync(path.join(distDir, 'assets/styles'), { recursive: true });
    // entry + one eager vendor preload + one stylesheet; one lazy chunk NOT in html.
    const write = (rel: string, bytes: number) =>
      fs.writeFileSync(path.join(distDir, rel), Buffer.alloc(bytes));
    write('assets/scripts/index-AbC123.js', 100 * 1024); // mixed-case hash on purpose
    write('assets/scripts/vendor-react-dom-XyZ.js', 200 * 1024);
    write('assets/scripts/LazyRoute-Qq9.js', 500 * 1024); // lazy: not referenced by html
    write('assets/styles/index-D5.css', 50 * 1024);
    fs.writeFileSync(
      path.join(distDir, 'index.html'),
      `<!doctype html><html><head>
        <script type="module" src="/assets/scripts/index-AbC123.js"></script>
        <link rel="modulepreload" href="/assets/scripts/vendor-react-dom-XyZ.js">
        <link rel="stylesheet" href="/assets/styles/index-D5.css">
      </head><body></body></html>`
    );
  });

  afterAll(() => {
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  it('sums only index.html-referenced assets into the initial payload', () => {
    const stats = collectBundleStats(distDir);
    expect(stats.initialJsKb).toBe(300); // entry 100 + eager vendor 200; lazy 500 excluded
    expect(stats.initialCssKb).toBe(50);
  });

  it('finds the largest chunk across ALL chunks (incl. lazy)', () => {
    const stats = collectBundleStats(distDir);
    expect(stats.largestChunk.file).toContain('LazyRoute-Qq9.js');
    expect(stats.largestChunk.kb).toBe(500);
    expect(stats.chunkCount).toBe(3);
  });

  it('throws a clear error when the build output is missing', () => {
    expect(() => collectBundleStats(path.join(distDir, 'nope'))).toThrow(/Run the build/);
  });
});

describe('check-bundle-budget — PDF renderer chunks stay off the static path', () => {
  const reactPdf = { file: 'assets/scripts/react-pdf.browser-DK2aTDOG.js', source: 'x.yogaNode=1' };
  const pdfLib = {
    file: 'assets/scripts/PDFButton-B7ojBW5L.js',
    source: 'throw "no `fontkit` instance was found"',
  };

  it('finds a jsPDF chunk by its marker and fails a page chunk that statically imports it (MYK9-2582)', () => {
    const jspdf = {
      file: 'assets/scripts/reportReadinessCopy-BETgnjdX.js',
      source: 'throw new Error("jsPDF PubSub: bad topic")',
    };
    const edges = findPdfStaticImports([
      jspdf,
      {
        file: 'assets/scripts/ReportsPage-B9-PL9mC.js',
        source: `import{a}from"./reportReadinessCopy-BETgnjdX.js";`,
      },
      {
        file: 'assets/scripts/renderPacketPdf-C7P0r3b5.js',
        source: `import{a}from"./reportReadinessCopy-BETgnjdX.js";`,
      },
    ]);
    expect(edges.map(edge => [edge.importer, edge.kind])).toEqual([
      ['assets/scripts/ReportsPage-B9-PL9mC.js', 'jspdf'],
      ['assets/scripts/renderPacketPdf-C7P0r3b5.js', 'jspdf'],
    ]);
    expect(evaluatePdfChunkImports(edges, PDF_CHUNK_POLICY).map(v => v.file)).toEqual([
      'assets/scripts/ReportsPage-B9-PL9mC.js',
    ]);
  });

  it('derives the chunk name from the emitted file name, hash dashes included', () => {
    expect(chunkName('assets/scripts/ShowDetailsPage-hFmFCtUs.js')).toBe('ShowDetailsPage');
    expect(chunkName('assets/scripts/HeadlineEntryBlankDocument--WK-WbDU.js')).toBe(
      'HeadlineEntryBlankDocument'
    );
    expect(chunkName('assets/scripts/react-pdf.browser-DK2aTDOG.js')).toBe('react-pdf.browser');
  });

  it('finds a page chunk that statically imports the react-pdf chunk, with either quote style', () => {
    const edges = findPdfStaticImports([
      reactPdf,
      {
        file: 'assets/scripts/ShowDetailsPage-hFmFCtUs.js',
        source: `import{Text}from'./react-pdf.browser-DK2aTDOG.js';`,
      },
      {
        file: 'assets/scripts/RegistrationWizardPage-Dgqko_Q-.js',
        source: `import{Text}from"./react-pdf.browser-DK2aTDOG.js";`,
      },
      {
        file: 'assets/scripts/ShowDeskPanel-BEGYGcOj.js',
        source: `import'./react-pdf.browser-DK2aTDOG.js';`,
      },
    ]);

    expect(edges.map(e => [e.importer, e.imported, e.kind])).toEqual([
      ['assets/scripts/ShowDetailsPage-hFmFCtUs.js', reactPdf.file, 'react-pdf'],
      ['assets/scripts/RegistrationWizardPage-Dgqko_Q-.js', reactPdf.file, 'react-pdf'],
      ['assets/scripts/ShowDeskPanel-BEGYGcOj.js', reactPdf.file, 'react-pdf'],
    ]);
  });

  it('does not count a dynamic import() of a PDF chunk', () => {
    const edges = findPdfStaticImports([
      reactPdf,
      {
        file: 'assets/scripts/ShowDetailsPage-hFmFCtUs.js',
        source: `const l=()=>import('./react-pdf.browser-DK2aTDOG.js');const m=()=>import("./react-pdf.browser-DK2aTDOG.js");`,
      },
    ]);

    expect(edges).toEqual([]);
  });

  it('finds the pdf-lib chunk by its fontkit marker', () => {
    const edges = findPdfStaticImports([
      pdfLib,
      {
        file: 'assets/scripts/ShowDeskPanel-BEGYGcOj.js',
        source: `import{a}from'./PDFButton-B7ojBW5L.js';`,
      },
    ]);

    expect(edges).toEqual([
      {
        importer: 'assets/scripts/ShowDeskPanel-BEGYGcOj.js',
        imported: pdfLib.file,
        kind: 'pdf-lib',
      },
    ]);
  });

  it('does not match a chunk whose name only starts like a PDF chunk', () => {
    const edges = findPdfStaticImports([
      reactPdf,
      {
        file: 'assets/scripts/Other-AAAAAAAA.js',
        source: `import{a}from'./react-pdf.browser-DK2aTDOG.js.map';`,
      },
    ]);

    expect(edges).toEqual([]);
  });

  it('flags a page chunk and names both chunks in the violation', () => {
    const violations = evaluateBudgets({
      initialJsKb: 1,
      initialCssKb: 1,
      largestChunk: { file: 'x.js', kb: 1 },
      pdfStaticImports: [
        {
          importer: 'assets/scripts/ShowDetailsPage-hFmFCtUs.js',
          imported: reactPdf.file,
          kind: 'react-pdf',
        },
      ],
    });

    expect(violations).toHaveLength(1);
    expect(violations[0].file).toBe('assets/scripts/ShowDetailsPage-hFmFCtUs.js');
    expect(violations[0].imported).toBe(reactPdf.file);
    expect(violations[0].message).toContain('ShowDetailsPage-hFmFCtUs.js');
    expect(violations[0].message).toContain('react-pdf.browser-DK2aTDOG.js');
  });

  it('allows the lazy chunks that exist to hold PDF code', () => {
    const lazy = [
      'HeadlineEntryBlankDocument--WK-WbDU',
      'pdfFonts-pv7eJEXa',
      'publishExperience-BP5eabl_',
      'PremiumPdfDownloadLink-AbCdEfGh',
      'UKCPremiumTemplate-CacC6rjY',
      'mergeReportPdfs-f3fNLvY6',
      'officialPdfDownload-Bnyr6Inq',
    ].map(name => ({
      importer: `assets/scripts/${name}.js`,
      imported: reactPdf.file,
      kind: 'react-pdf',
    }));

    expect(evaluatePdfChunkImports(lazy, PDF_CHUNK_POLICY)).toEqual([]);
  });

  it('tolerates exactly the known Reports route import of pdf-lib, and no more', () => {
    const edge = (hash: string, kind = 'pdf-lib') => ({
      importer: `assets/scripts/ReportsPage-${hash}.js`,
      imported: pdfLib.file,
      kind,
    });

    expect(evaluatePdfChunkImports([edge('G_PEI8ZQ')], PDF_CHUNK_POLICY)).toEqual([]);
    expect(
      evaluatePdfChunkImports([edge('G_PEI8ZQ'), edge('Xr9fGu1Z')], PDF_CHUNK_POLICY)
    ).toHaveLength(2);
    // The tolerance is for pdf-lib only: the Reports chunk importing react-pdf is a violation.
    expect(evaluatePdfChunkImports([edge('G_PEI8ZQ', 'react-pdf')], PDF_CHUNK_POLICY)).toHaveLength(
      1
    );
  });

  describe('against a built dist on disk', () => {
    function buildDist(pageSource: string) {
      const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-pdf-'));
      fs.mkdirSync(path.join(dist, 'assets/scripts'), { recursive: true });
      fs.writeFileSync(
        path.join(dist, 'index.html'),
        '<!doctype html><html><head><script type="module" src="/assets/scripts/index-AbC123xy.js"></script></head></html>'
      );
      const write = (name: string, source: string) =>
        fs.writeFileSync(path.join(dist, 'assets/scripts', name), source);
      write('index-AbC123xy.js', 'console.log(1)');
      write('router-Rt1.js', 'console.log(2)');
      write('route-table-Rt1.js', 'console.log(2)');
      write('react-pdf.browser-DK2aTDOG.js', 'export{a as Text};let yogaNode=1');
      write('ShowDetailsPage-hFmFCtUs.js', pageSource);
      for (const name of ON_DEMAND_CHUNKS) {
        if (name !== 'react-pdf.browser') write(`${name}-Ab12Cd34.js`, 'console.log(3)');
      }
      return dist;
    }

    it('fails when a page chunk statically imports the PDF chunk', () => {
      const dist = buildDist(`import{a as Text}from'./react-pdf.browser-DK2aTDOG.js';`);
      try {
        const stats = collectBundleStats(dist);
        expect(stats.pdfChunkFiles).toEqual(['assets/scripts/react-pdf.browser-DK2aTDOG.js']);
        const violations = evaluateBudgets(stats, BUDGETS);
        expect(violations.map(v => v.file)).toEqual(['assets/scripts/ShowDetailsPage-hFmFCtUs.js']);
      } finally {
        fs.rmSync(dist, { recursive: true, force: true });
      }
    });

    it('passes when the same page loads the PDF chunk with a dynamic import', () => {
      const dist = buildDist(`const load=()=>import('./react-pdf.browser-DK2aTDOG.js');`);
      try {
        const stats = collectBundleStats(dist);
        expect(stats.pdfChunkFiles).toEqual(['assets/scripts/react-pdf.browser-DK2aTDOG.js']);
        expect(evaluateBudgets(stats, BUDGETS)).toEqual([]);
      } finally {
        fs.rmSync(dist, { recursive: true, force: true });
      }
    });
  });
});

// MYK9-2150: a build made without VITE_SUPABASE_URL keeps the throw in supabaseClient.ts and
// loses the code after it. For weeks this check passed on such a build (a 484 KB startup file
// while production shipped 2,240 KB), so a build that carries the throw must fail outright.
describe('check-bundle-budget — the build measured must be the app', () => {
  const within = {
    initialJsKb: 700,
    initialCssKb: 290,
    largestChunk: { file: 'vendor.js', kb: 1200 },
  };

  function buildDist(entrySource: string) {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-env-'));
    fs.mkdirSync(path.join(dist, 'assets/scripts'), { recursive: true });
    fs.writeFileSync(
      path.join(dist, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/scripts/index-AbC123xy.js"></script></head></html>'
    );
    fs.writeFileSync(path.join(dist, 'assets/scripts', 'index-AbC123xy.js'), entrySource);
    fs.writeFileSync(path.join(dist, 'assets/scripts', 'router-Rt1.js'), 'console.log(2)');
    fs.writeFileSync(path.join(dist, 'assets/scripts', 'route-table-Rt1.js'), 'console.log(2)');
    for (const name of ON_DEMAND_CHUNKS) {
      fs.writeFileSync(path.join(dist, 'assets/scripts', `${name}-Ab12Cd34.js`), 'console.log(3)');
    }
    return dist;
  }

  it('fails a build whose chunk carries the missing-variable throw, however small it is', () => {
    const dist = buildDist(`throw new Error('${ENV_MISSING_MARKER}SUPABASE_URL');`);
    try {
      const stats = collectBundleStats(dist);
      expect(stats.builtWithoutEnvironmentFiles).toEqual(['assets/scripts/index-AbC123xy.js']);
      const violations = evaluateBudgets(stats, BUDGETS);
      expect(violations).toHaveLength(1);
      expect(violations[0].metric).toBe('Build made without the environment');
      expect(violations[0].file).toBe('assets/scripts/index-AbC123xy.js');
    } finally {
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });

  it('passes a build with no such throw in any chunk', () => {
    const dist = buildDist('console.log("the app")');
    try {
      const stats = collectBundleStats(dist);
      expect(stats.builtWithoutEnvironmentFiles).toEqual([]);
      expect(evaluateBudgets(stats, BUDGETS)).toEqual([]);
    } finally {
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });

  it('reports the missing environment before any size', () => {
    const violations = evaluateBudgets(
      {
        ...within,
        initialJsKb: BUDGETS.initialJsKb + 1,
        builtWithoutEnvironmentFiles: ['assets/scripts/index-AbC123xy.js'],
      },
      BUDGETS
    );
    expect(violations.map(v => v.metric)).toEqual([
      'Build made without the environment',
      'Initial JS',
    ]);
  });

  it('skips the rule when the stats carry no environment facts', () => {
    expect(evaluateBudgets(within, BUDGETS)).toEqual([]);
  });

  // Positive control: the marker is the wording of a throw in another file. If that wording
  // changes, the rule above would pass every build without saying so.
  it('matches the throw supabaseClient.ts really makes', () => {
    const client = fs.readFileSync(
      path.resolve(__dirname, '../../services/database/supabaseClient.ts'),
      'utf8'
    );
    expect(client).toContain(`throw new Error('${ENV_MISSING_MARKER}SUPABASE_URL')`);
    expect(client).toContain(`throw new Error('${ENV_MISSING_MARKER}SUPABASE_ANON_KEY')`);
  });
});

describe('check-bundle-budget — initial-load ceilings', () => {
  // MYK9-2140 moved the signed-in app out of the startup file. A change that puts it back
  // has to raise these on purpose, here, where a reviewer sees it.
  it('pins the initial-load ceilings', () => {
    expect(BUDGETS.initialJsKb).toBe(820);
    expect(BUDGETS.maxChunkKb).toBe(1345);
    expect(BUDGETS.routerChunkKb).toBe(1210);
  });
});

describe('check-bundle-budget — precache rules', () => {
  const within = {
    initialJsKb: 700,
    initialCssKb: 290,
    largestChunk: { file: 'vendor.js', kb: 1200 },
    precacheTotalKb: 9000,
    largestNonCodePrecached: { file: 'pwa-512x512.png', kb: 40 },
  };

  // The total was 12288 (MYK9-1356) until MYK9-2150, then 13312 on the real build, then 12544
  // (MYK9-2585) once the site-admin pages left the first download, then 12552 (MYK9-3064: main
  // had 0.5 KB left; the club waiver screens load on first use, the wizard's clone copy stays).
  // Then 12560 (MYK9-3070, 2026-12-16: the draw window rule measured 12552.7).
  // Then 12568 (MYK9-3126, 2026-12-16: the premium rule text measured 12562.4).
  // Then 12576 (MYK9-3147, 2026-12-16: the entry-access wording measured 12568.6).
  // MYK9-3128 (2026-12-16): the venue profile resolver measured 12574, so 12576 stands.
  // Then 12576 (MYK9-3149, 2026-12-16: the copy-scope label measured 12568.3).
  // Then 12584 (MYK9-3139, with MYK9-3147 and MYK9-3128 together).
  // Then 12608 (MYK9-3130, 2026-12-17: the device's placement rule and the reconnect comparison, on top of 12584).
  // Then 12612 (MYK9-3150, 2026-12-17: three added catalogue rows on top of that).
  // It only comes down from here.
  // MYK9-3166: the total is now PRECACHE_BASE_KB plus bundle-allowances/MYK9-<n>.json, one file per
  // PR, so the base is pinned here and a PR that needs room adds its own file instead of editing
  // this number (which made every parallel PR conflict).
  // Then 12996.2 (MYK9-3396, 2026-12-23: the 384.2 KB of allowances folded in, no room added).
  // Then 13396.2 (MYK9-3721, 2026-12-29: the full 400 KB of allowances folded in, no room added).
  it('pins the precache ceilings', () => {
    expect(PRECACHE_BASE_KB).toBe(13396.2);
    expect(BUDGETS.precacheTotalKb).toBe(
      PRECACHE_BASE_KB + readPrecacheAllowances(PRECACHE_ALLOWANCE_DIR).totalKb
    );
    expect(BUDGETS.precacheNonCodeFileKb).toBe(1024);
  });

  it('has no malformed allowance file in the repo', () => {
    expect(readPrecacheAllowances(PRECACHE_ALLOWANCE_DIR).problems).toEqual([]);
  });

  it('passes when the precache is within both ceilings', () => {
    expect(evaluateBudgets(within, BUDGETS)).toEqual([]);
  });

  it('passes at exactly the ceilings (strictly-greater gate)', () => {
    const atLimit = {
      ...within,
      precacheTotalKb: BUDGETS.precacheTotalKb,
      largestNonCodePrecached: { file: 'a.png', kb: BUDGETS.precacheNonCodeFileKb },
    };
    expect(evaluateBudgets(atLimit, BUDGETS)).toEqual([]);
  });

  it('flags a precache total over the ceiling', () => {
    const v = evaluateBudgets({ ...within, precacheTotalKb: BUDGETS.precacheTotalKb + 1 }, BUDGETS);
    expect(v).toHaveLength(1);
    expect(v[0].metric).toBe('Precache total');
    expect(v[0].actual).toBe(BUDGETS.precacheTotalKb + 1);
  });

  it('flags a non-code file over 1 MB and names it', () => {
    const v = evaluateBudgets(
      { ...within, largestNonCodePrecached: { file: 'images/hero.png', kb: 2200 } },
      BUDGETS
    );
    expect(v).toHaveLength(1);
    expect(v[0].metric).toContain('images/hero.png');
    expect(v[0].budget).toBe(BUDGETS.precacheNonCodeFileKb);
  });

  it('skips precache rules when the stats carry no precache facts', () => {
    const plain = {
      initialJsKb: within.initialJsKb,
      initialCssKb: within.initialCssKb,
      largestChunk: within.largestChunk,
    };
    expect(evaluateBudgets(plain, BUDGETS)).toEqual([]);
  });
});

describe('check-bundle-budget — parsePrecacheUrls', () => {
  it('extracts url pairs from minified workbox manifest output, deduped and normalised', () => {
    const sw =
      'x([{"revision":null,"url":"assets/scripts/a-1.js"},{"revision":"abc","url":"/index.html"},' +
      '{"revision":"d","url":"stats.html?__WB_REVISION__=d"},{"revision":null,"url":"assets/scripts/a-1.js"}]);' +
      'icon:"/pwa-192x192.png"';
    expect(parsePrecacheUrls(sw)).toEqual(['assets/scripts/a-1.js', 'index.html', 'stats.html']);
  });
});

describe('check-bundle-budget — collectBundleStats precache manifest', () => {
  let distDir: string;

  beforeAll(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-sw-'));
    fs.mkdirSync(path.join(distDir, 'assets/scripts'), { recursive: true });
    const write = (rel: string, kb: number) =>
      fs.writeFileSync(path.join(distDir, rel), Buffer.alloc(kb * 1024));
    write('assets/scripts/index-A.js', 100);
    write('assets/scripts/lazy-B.js', 300);
    write('assets/scripts/router-Rt1.js', 1);
    write('assets/scripts/route-table-Rt1.js', 1);
    write('stats.html', 4500);
    write('pwa-192x192.png', 20);
    write('not-precached.pdf', 3000); // on disk but absent from the manifest
    for (const name of ON_DEMAND_CHUNKS) write(`assets/scripts/${name}-Ab12Cd34.js`, 1);
    fs.writeFileSync(
      path.join(distDir, 'index.html'),
      '<!doctype html><script type="module" src="/assets/scripts/index-A.js"></script>'
    );
    fs.writeFileSync(
      path.join(distDir, 'sw-custom.js'),
      'precache([{"url":"assets/scripts/index-A.js"},{"url":"assets/scripts/lazy-B.js"},' +
        '{"url":"stats.html"},{"url":"pwa-192x192.png"},{"url":"gone.png"}])'
    );
  });

  afterAll(() => {
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  it('totals only manifest files that exist and reports the largest non-code one', () => {
    const stats = collectBundleStats(distDir);
    expect(stats.precacheManifestFound).toBe(true);
    expect(stats.precacheFileCount).toBe(4);
    expect(stats.precacheTotalKb).toBe(100 + 300 + 4500 + 20);
    expect(stats.largestNonCodePrecached).toEqual({ file: 'stats.html', kb: 4500 });
  });

  it('turns a precached treemap into a budget violation end to end', () => {
    const v = evaluateBudgets(collectBundleStats(distDir), BUDGETS);
    expect(v.map(x => x.metric)).toEqual(['Largest non-code precached file (stats.html)']);
  });

  it('passes when every on-demand chunk is built', () => {
    expect(collectBundleStats(distDir).onDemandMissing).toEqual([]);
  });

  it('does not count on-demand chunks in the manifest toward the first download', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-ondemand-'));
    try {
      fs.mkdirSync(path.join(dir, 'assets/scripts'), { recursive: true });
      for (const name of ON_DEMAND_CHUNKS) {
        fs.writeFileSync(path.join(dir, `assets/scripts/${name}-Ab12Cd34.js`), Buffer.alloc(2048));
      }
      fs.writeFileSync(path.join(dir, 'assets/scripts/index-A.js'), Buffer.alloc(1024));
      fs.writeFileSync(path.join(dir, 'assets/scripts/router-Rt1.js'), 'x');
      fs.writeFileSync(path.join(dir, 'assets/scripts/route-table-Rt1.js'), 'x');
      fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
      const manifest = [
        ...ON_DEMAND_CHUNKS.map(name => `{"url":"assets/scripts/${name}-Ab12Cd34.js"}`),
        '{"url":"assets/scripts/index-A.js"}',
      ];
      fs.writeFileSync(path.join(dir, 'sw-custom.js'), `precache([${manifest.join(',')}])`);
      const stats = collectBundleStats(dir);
      expect(stats.precacheFileCount).toBe(1);
      expect(stats.precacheTotalKb).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flags an on-demand chunk name that no build carries any more', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-missing-'));
    try {
      fs.mkdirSync(path.join(dir, 'assets/scripts'), { recursive: true });
      const [missingName, ...present] = ON_DEMAND_CHUNKS;
      for (const name of present) {
        fs.writeFileSync(path.join(dir, `assets/scripts/${name}-Ab12Cd34.js`), 'x');
      }
      fs.writeFileSync(path.join(dir, 'assets/scripts/router-Rt1.js'), 'x');
      fs.writeFileSync(path.join(dir, 'assets/scripts/route-table-Rt1.js'), 'x');
      fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
      fs.writeFileSync(path.join(dir, 'sw-custom.js'), 'precache([])');
      const v = evaluateBudgets(collectBundleStats(dir), BUDGETS);
      expect(v.map(x => [x.metric, x.file])).toEqual([
        ['On-demand chunk not found in the build', missingName],
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps every PDF library in the first download: printing at the show must not depend on a cache warm-up', () => {
    for (const name of ['react-pdf.browser', 'es', 'jspdf.es.min', 'html2canvas.esm']) {
      expect(ON_DEMAND_CHUNKS).not.toContain(name);
    }
  });

  it('reports no manifest when dist has no sw-custom.js', () => {
    // Own directory: deleting the shared fixture's sw-custom.js would make the
    // tests above order-dependent under CI's shuffled test sequence.
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-budget-nosw-'));
    try {
      fs.writeFileSync(path.join(bare, 'index.html'), '<!doctype html>');
      expect(collectBundleStats(bare).precacheManifestFound).toBe(false);
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
  });
});

describe('check-bundle-budget — precache allowances', () => {
  // A fresh directory per test: no test depends on what another wrote (isolated and shuffled runs).
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const put = (name: string, body: unknown) =>
    fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body));
  const entry = (issue: string, kb: number) => ({
    issue,
    kb,
    reason: 'new screen text that cannot shrink',
  });

  it('is empty and clean for a missing directory', () => {
    expect(readPrecacheAllowances(path.join(dir, 'nope'))).toEqual({
      entries: [],
      problems: [],
      totalKb: 0,
    });
  });

  it('sums valid files and ignores non-JSON files', () => {
    put('MYK9-1.json', entry('MYK9-1', 2));
    put('MYK9-2.json', entry('MYK9-2', 3.5));
    put('README.md', 'notes');
    const r = readPrecacheAllowances(dir);
    expect(r.problems).toEqual([]);
    expect(r.totalKb).toBe(5.5);
    expect(r.entries.map(e => e.issue)).toEqual(['MYK9-1', 'MYK9-2']);
  });

  it('leaves a bad file out of the total and names it', () => {
    put('MYK9-1.json', entry('MYK9-1', 2));
    put('MYK9-2.json', entry('MYK9-2', 3.5));
    put('MYK9-3.json', entry('MYK9-9', 4));
    put('MYK9-4.json', { ...entry('MYK9-4', 4), kb: MAX_ALLOWANCE_KB + 1 });
    put('MYK9-5.json', { issue: 'MYK9-5', kb: 4, reason: 'short' });
    put('MYK9-6.json', '{nope');
    put('notes.json', entry('MYK9-7', 1));
    const r = readPrecacheAllowances(dir);
    expect(r.totalKb).toBe(5.5);
    expect(r.problems.map(p => p.split(':')[0]).sort()).toEqual([
      'MYK9-3.json',
      'MYK9-4.json',
      'MYK9-5.json',
      'MYK9-6.json',
      'notes.json',
    ]);
  });

  it('flags a total over the cap so the files get folded into the base', () => {
    const n = Math.ceil(MAX_ALLOWANCE_TOTAL_KB / MAX_ALLOWANCE_KB) + 1;
    for (let i = 1; i <= n; i += 1) {
      put(`MYK9-${i}.json`, entry(`MYK9-${i}`, MAX_ALLOWANCE_KB));
    }
    expect(readPrecacheAllowances(dir).problems.join(' ')).toContain('fold them into');
  });
});

describe('check-bundle-budget — on-demand chunks', () => {
  const chunk = (file: string, source = '') => ({ file: `assets/scripts/${file}`, source });
  const onDemand = chunk('clubWaiverLibrary-AAAAAAAA.js');
  const stats = {
    initialJsKb: 1,
    initialCssKb: 1,
    largestChunk: { file: 'assets/scripts/x.js', kb: 1 },
  };

  it('reports a precached chunk that statically imports an on-demand one (MYK9-3359)', () => {
    const palette = chunk(
      'CommandPalette-BBBBBBBB.js',
      'import{a as b}from"./clubWaiverLibrary-AAAAAAAA.js";'
    );
    const edges = findOnDemandStaticImports([onDemand, palette], ['clubWaiverLibrary']);
    expect(edges).toEqual([{ importer: palette.file, imported: onDemand.file }]);
    expect(evaluateBudgets({ ...stats, onDemandStaticImports: edges })).toHaveLength(1);
  });

  it('allows a dynamic import, and an import between on-demand chunks', () => {
    const page = chunk('Page-CCCCCCCC.js', 'import("./clubWaiverLibrary-AAAAAAAA.js")');
    const card = chunk('ClubWaiversCard-DDDDDDDD.js', 'from"./clubWaiverLibrary-AAAAAAAA.js"');
    expect(
      findOnDemandStaticImports([onDemand, page, card], ['clubWaiverLibrary', 'ClubWaiversCard'])
    ).toEqual([]);
  });
});

// MYK9-3455: React's HTML renderer is for reports and labels, which load on demand. A rule that
// files it with react-dom puts about 200 KB back on every visitor's first load.
describe('check-bundle-budget — the HTML renderer stays out of startup', () => {
  const build = (holder: string) => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-ssr-'));
    fs.mkdirSync(path.join(dist, 'assets/scripts'), { recursive: true });
    for (const name of ['index-A.js', 'vendor-react-dom-B.js', 'router-C.js', 'ReportsPage-D.js']) {
      const source = name === holder ? `e.${SERVER_RENDER_MARKER}=t` : 'export {}';
      fs.writeFileSync(path.join(dist, 'assets/scripts', name), source);
    }
    // The route table imports the router, never the reverse, and every visitor loads it.
    fs.writeFileSync(
      path.join(dist, 'assets/scripts/route-table-F.js'),
      holder === 'route-table-F.js' ? `e.${SERVER_RENDER_MARKER}=t` : 'export {}'
    );
    // The shell reaches shared code through a chunk that index.html never names.
    fs.appendFileSync(path.join(dist, 'assets/scripts/router-C.js'), ';import"./shared-E.js"');
    fs.writeFileSync(
      path.join(dist, 'assets/scripts/shared-E.js'),
      holder === 'shared-E.js' ? `e.${SERVER_RENDER_MARKER}=t` : 'export {}'
    );
    fs.writeFileSync(
      path.join(dist, 'index.html'),
      `<script type="module" src="/assets/scripts/index-A.js"></script>
       <link rel="modulepreload" href="/assets/scripts/vendor-react-dom-B.js">`
    );
    return dist;
  };

  const violationsFor = (holder: string) => {
    const dist = build(holder);
    try {
      return evaluateBudgets(collectBundleStats(dist), BUDGETS).filter(
        v => v.metric === 'HTML renderer in a startup file'
      );
    } finally {
      fs.rmSync(dist, { recursive: true, force: true });
    }
  };

  it.each(['vendor-react-dom-B.js', 'router-C.js', 'shared-E.js', 'route-table-F.js'])(
    'fails when %s carries it',
    holder => {
      expect(violationsFor(holder).map(v => v.file)).toEqual([`assets/scripts/${holder}`]);
    }
  );

  it('allows it in a page that loads on demand', () => {
    expect(violationsFor('ReportsPage-D.js')).toEqual([]);
  });

  it('fails rather than passes when a shell chunk is not in the build', () => {
    const dist = build('none');
    try {
      fs.rmSync(path.join(dist, 'assets/scripts/route-table-F.js'));
      const violations = evaluateBudgets(collectBundleStats(dist), BUDGETS);
      expect(violations.map(v => v.metric)).toContain('Shell chunk not found');
    } finally {
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });
});
