/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __APP_VERSION__: string;
/** Chunk names the service worker leaves out of the precache (ON_DEMAND_CHUNKS). */
declare const __ON_DEMAND_CHUNKS__: readonly string[];

interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string;
  /** MYK9-3709: 'practice' only in a build for dev.myk9show.com. */
  readonly VITE_SITE_ENV?: string;
  readonly VITE_SENTRY_ENVIRONMENT?: string;
  readonly VITE_SENTRY_TRACES_SAMPLE_RATE?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  /** Ring-alert sending number, shown to an exhibitor who replied STOP. */
  readonly VITE_SMS_SENDING_NUMBER?: string;
  /** MYK9-3244: 'true' builds the app with the class bundle on (load rehearsals only). */
  readonly VITE_CLASS_BUNDLE?: string;
}
