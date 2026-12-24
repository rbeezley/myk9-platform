import type { Plugin } from 'vite';

export interface BuildStamp {
  time: string;
  sha: string;
  message: string;
}

/**
 * MYK9-3451: the build's time and commit go in index.html, never into a script. A value that
 * changes every build renames the script holding it, and every file that imports that one.
 * src/config/appVersion.ts reads it back.
 */
export function buildStampPlugin(stamp: BuildStamp): Plugin {
  return {
    name: 'myk9-build-stamp',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          name: 'myk9-build',
          'data-time': stamp.time,
          'data-sha': stamp.sha,
          'data-message': stamp.message,
        },
        injectTo: 'head',
      },
    ],
  };
}
