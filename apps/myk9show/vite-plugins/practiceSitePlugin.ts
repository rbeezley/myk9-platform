import type { Plugin } from 'vite';

/** MYK9-3709: keeps a practice-site build (VITE_SITE_ENV=practice) out of search. */
export function practiceSitePlugin(): Plugin {
  let practice = false;
  return {
    name: 'myk9-practice-site',
    configResolved(config) {
      practice = config.env.VITE_SITE_ENV === 'practice';
    },
    transformIndexHtml() {
      return practice
        ? [
            {
              tag: 'meta',
              attrs: { name: 'robots', content: 'noindex, nofollow' },
              injectTo: 'head',
            },
          ]
        : [];
    },
  };
}
