import type { Plugin } from 'vite';

/**
 * MYK9-3451: src/start.ts loads src/main.tsx with `import()`, so this puts main's files back in
 * index.html. The browser fetches them alongside the start file, and the stylesheet still blocks
 * the first paint.
 */
export function preloadStartPlugin(): Plugin {
  return {
    name: 'myk9-preload-start',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        if (!bundle) return []; // the dev server has no built files
        const chunks = Object.values(bundle).filter(output => output.type === 'chunk');
        const main = chunks.find(chunk => chunk.facadeModuleId?.endsWith('/src/main.tsx'));
        if (!main) throw new Error('preloadStartPlugin: no chunk was built for src/main.tsx');
        const entry = chunks.find(chunk => chunk.isEntry);
        const scripts = new Set([main.fileName]);
        const styles = new Set<string>();
        for (const fileName of scripts) {
          const chunk = bundle[fileName];
          if (chunk?.type !== 'chunk') continue;
          chunk.imports.forEach(imported => scripts.add(imported));
          chunk.viteMetadata?.importedCss.forEach(css => styles.add(css));
        }
        // Vite already links what the start file imports itself.
        for (const fileName of [entry?.fileName, ...(entry?.imports ?? [])]) {
          if (fileName) scripts.delete(fileName);
        }
        return [
          ...[...scripts].map(fileName => ({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `/${fileName}` },
            injectTo: 'head' as const,
          })),
          ...[...styles].map(fileName => ({
            tag: 'link',
            attrs: { rel: 'stylesheet', crossorigin: true, href: `/${fileName}` },
            injectTo: 'head' as const,
          })),
        ];
      },
    },
  };
}
