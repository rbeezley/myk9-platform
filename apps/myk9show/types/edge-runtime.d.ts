/**
 * Minimal ambient declarations for the Deno globals used by the edge-function
 * modules that `tsconfig.edge-tests.json` typechecks.
 *
 * Scoped deliberately: this file is included ONLY by `tsconfig.edge-tests.json`,
 * never by `tsconfig.app.json` / `tsconfig.test.json`, so browser/app code cannot
 * accidentally reach for `Deno`. It also lives outside `supabase/functions/`, so
 * the real Deno runtime (and `supabase functions deploy`) never sees it and there
 * is no conflict with Deno's own built-in `lib.deno.d.ts`.
 *
 * Keep it narrow — add a member only when a typechecked module actually uses it.
 * A missing member should surface as a compile error, not be papered over with
 * `any`.
 */
declare const Deno: {
  env: {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
    toObject(): Record<string, string>;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

// calendar-feed/index.ts serves with the Deno std `serve` imported by URL; its
// entrypoint test (MYK9-2954) imports that module, so tsc needs the one member.
declare module 'https://deno.land/std@0.168.0/http/server.ts' {
  export function serve(handler: (req: Request) => Response | Promise<Response>): void;
}

// jspdf's declaration file is global-style, so tsc cannot map the `npm:` specifier
// to it as a path. Re-export the installed package under the Deno specifier.
declare module 'npm:jspdf@4.2.1' {
  export { jsPDF } from 'jspdf';
}

// send-push-notification/index.ts is imported by its entrypoint test (MYK9-2954);
// it uses only these two web-push members.
declare module 'npm:web-push@3.6.7' {
  const webpush: {
    setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
    sendNotification(subscription: unknown, payload?: string, options?: unknown): Promise<unknown>;
  };
  export default webpush;
}
