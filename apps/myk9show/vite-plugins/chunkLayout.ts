/**
 * MYK9-3451: how the app's code is split, so a deploy renames only what changed.
 *
 * A built file's name carries a hash of its content, and its content names every file it imports.
 * So when a file that names the pages is also imported by those pages, changing one page renames
 * them all and every device downloads the app again. The files that name pages are src/start.ts
 * and the route table, and nothing imports either. scripts/check-rename-radius.js holds this on
 * the built output.
 */

/** The files that name the pages in `import()`. */
const ROUTE_TABLE =
  /\/src\/(router\.tsx|routerComponents\.tsx|routes\/[A-Za-z]+Routes\.tsx|components\/WizardSurfaceGate\.tsx)$/;

/** The installed package a module comes from, or null for the app's own code. */
function packageName(id: string): string | null {
  if (!id.includes('node_modules')) return null;
  // Read the name after the LAST `node_modules/`: pnpm puts peer deps in its store directory
  // names (`recharts@2_react-dom@18/`), so a substring match would file every React library with
  // React and drag it onto the first load.
  const [scope, name] = (id.split('node_modules/').pop() ?? '').split('/');
  return scope?.startsWith('@') ? `${scope}/${name}` : (scope ?? null);
}

/**
 * MYK9-3455: React's HTML renderer ships inside the react-dom package but only reports, labels,
 * the setup sheet and the packets use it, so it must not travel with React on every first load.
 * A chunk of its own, so a change to report code does not make devices download it again.
 * scripts/check-bundle-budget.js holds this on the built output.
 */
const HTML_RENDERER = /\/node_modules\/react-dom\/(server[.\w-]*\.js|cjs\/react-dom-server)/;

export function manualChunks(id: string): string | undefined {
  // Both are needed by vendor and app chunks alike, so they cannot live in either.
  if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
    return 'runtime-helpers';
  }
  if (HTML_RENDERER.test(id)) return 'vendor-react-dom-server';
  const pkg = packageName(id);
  if (pkg && ['react', 'react-dom', 'scheduler'].includes(pkg)) return 'vendor-react-dom';
  if (pkg?.startsWith('@supabase')) return 'vendor-supabase';
  // Scoring UI now loads with the signed-in shell rather than the guest tour.
  // Keep the offline database library cached independently of shell changes.
  if (pkg === 'dexie') return 'vendor-dexie';
  if (ROUTE_TABLE.test(id)) return 'route-table';
  // src/start.ts and the app both use these; in chunks of their own, nothing has to import the start.
  if (id.endsWith('/src/boot/installPromptCapture.ts')) return 'install-prompt';
  if (id.endsWith('/src/pages/passcodeHandoff.ts')) return 'passcode-handoff';
  // Everything else is split by Vite: each lazy library lands in a chunk loaded with its page.
  return undefined;
}

/** The signed-in shell keeps the `router` name the bundle budget measures. */
export function chunkFileName(chunk: { moduleIds: readonly string[] }): string {
  return chunk.moduleIds.some(id => id.endsWith('/src/App.tsx'))
    ? 'assets/scripts/router-[hash].js'
    : 'assets/scripts/[name]-[hash].js';
}
