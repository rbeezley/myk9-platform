import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { sanitizeFailureMessage } from './loadShardFailure';

/**
 * MYK9-126: a failed workflow record only says WHICH wait timed out. This keeps a
 * small text snapshot of what the page showed at that moment (heading, a text
 * excerpt, counts of the elements the workflows wait for, and recent console
 * errors), so a deterministic failure can be told apart from a slow one.
 *
 * Text only, never a screenshot or trace: those can carry tokens and form values,
 * and the shard artifact is JSON-only by design.
 */

export const MAX_PAGE_STATES_PER_SHARD = 12;
const MAX_TEXT_CHARS = 400;
const MAX_CONSOLE_ERRORS = 5;
const MAX_CONSOLE_CHARS = 200;
const SNAPSHOT_TIMEOUT_MS = 3_000;

export interface FailurePageState {
  readonly workload: string;
  readonly route: string;
  readonly title: string;
  readonly headings: readonly string[];
  readonly textExcerpt: string;
  readonly dogCards: number;
  readonly submitButtons: number;
  readonly online: boolean;
  readonly consoleErrors: readonly string[];
  /** Uncaught exceptions: a render crash shows here, not in the console. */
  readonly pageErrors: readonly string[];
  /** Recent HTTP errors and failed requests, as `status host/path` with no query string. */
  readonly badRequests: readonly string[];
  /** Did the app mount, and did its scripts load? */
  readonly rootChildren: number;
  readonly readyState: string;
  readonly scripts: {
    readonly loaded: number;
    readonly failed: number;
    readonly slowestMs: number;
  };
}

export interface ScriptTiming {
  readonly duration: number;
  readonly status?: number;
}

/** A script that answered 400 or more counts as failed only, never also as loaded. */
export function summarizeScripts(timings: readonly ScriptTiming[]): FailurePageState['scripts'] {
  const failed = timings.filter(timing => (timing.status ?? 200) >= 400).length;
  return {
    loaded: timings.length - failed,
    failed,
    slowestMs: Math.round(Math.max(0, ...timings.map(timing => timing.duration))),
  };
}

interface PageSignals {
  consoleErrors: string[];
  pageErrors: string[];
  badRequests: string[];
}

function remember(list: string[], entry: string): void {
  list.push(redactPageText(entry).slice(0, MAX_CONSOLE_CHARS));
  if (list.length > MAX_CONSOLE_ERRORS) list.shift();
}

/** Host and path only: query strings carry tokens and keys. */
function requestLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return '(unparseable url)';
  }
}

export function redactPageText(text: string): string {
  return sanitizeFailureMessage(text)
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '<email>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

export class FailurePageStateCollector {
  private readonly states: FailurePageState[] = [];
  private readonly signals = new WeakMap<Page, PageSignals>();

  constructor(
    private readonly shardIndex: number,
    private readonly directory = resolve(process.cwd(), 'test-results/load-shards')
  ) {}

  /** Remember recent console and page errors and failed requests, for the snapshot taken on failure. */
  watch(page: Page): void {
    const signals: PageSignals = { consoleErrors: [], pageErrors: [], badRequests: [] };
    this.signals.set(page, signals);
    page.on('console', message => {
      if (message.type() === 'error') remember(signals.consoleErrors, message.text());
    });
    page.on('pageerror', error => remember(signals.pageErrors, error.message));
    page.on('response', response => {
      if (response.status() >= 400) {
        remember(signals.badRequests, `${response.status()} ${requestLabel(response.url())}`);
      }
    });
    page.on('requestfailed', request =>
      remember(
        signals.badRequests,
        `failed ${requestLabel(request.url())} ${request.failure()?.errorText ?? ''}`
      )
    );
  }

  /** Best effort: a snapshot that cannot be taken must never change the run's outcome. */
  async capture(page: Page, workload: string, route: string): Promise<void> {
    if (this.states.length >= MAX_PAGE_STATES_PER_SHARD) return;
    try {
      const snapshot = await Promise.race([
        page.evaluate(() => ({
          title: document.title,
          headings: Array.from(document.querySelectorAll('h1,h2')).map(
            heading => heading.textContent ?? ''
          ),
          text: document.body?.innerText ?? '',
          dogCards: document.querySelectorAll('[data-testid="dog-card"]').length,
          submitButtons: document.querySelectorAll('[data-testid="submit-btn"]').length,
          online: navigator.onLine,
          rootChildren: document.getElementById('root')?.childElementCount ?? -1,
          readyState: document.readyState,
          scriptTimings: performance
            .getEntriesByType('resource')
            .filter(entry => (entry as PerformanceResourceTiming).initiatorType === 'script')
            .map(entry => ({
              duration: entry.duration,
              status: (entry as PerformanceResourceTiming & { responseStatus?: number })
                .responseStatus,
            })),
        })),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('snapshot timeout')), SNAPSHOT_TIMEOUT_MS)
        ),
      ]);
      // Checked again here: the cap is enforced in this synchronous step, after the
      // slow page read, so concurrent failures cannot overshoot it.
      if (this.states.length >= MAX_PAGE_STATES_PER_SHARD) return;
      this.states.push({
        workload,
        route: redactPageText(route),
        title: redactPageText(snapshot.title),
        headings: snapshot.headings.slice(0, 5).map(heading => redactPageText(heading)),
        textExcerpt: redactPageText(snapshot.text),
        dogCards: snapshot.dogCards,
        submitButtons: snapshot.submitButtons,
        online: snapshot.online,
        consoleErrors: [...(this.signals.get(page)?.consoleErrors ?? [])],
        pageErrors: [...(this.signals.get(page)?.pageErrors ?? [])],
        badRequests: [...(this.signals.get(page)?.badRequests ?? [])],
        rootChildren: snapshot.rootChildren,
        readyState: snapshot.readyState,
        scripts: summarizeScripts(snapshot.scriptTimings),
      });
    } catch {
      // Evidence only.
    }
  }

  /** Written once, when the sessions have settled, so there is nothing to coordinate. */
  async flush(): Promise<void> {
    if (this.states.length === 0) return;
    try {
      await mkdir(this.directory, { recursive: true });
      await writeFile(
        resolve(this.directory, `shard-${this.shardIndex}-page-states.json`),
        `${JSON.stringify(this.states, null, 2)}\n`
      );
    } catch {
      // Evidence only.
    }
  }
}
