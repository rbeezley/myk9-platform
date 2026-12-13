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
  /** Slots taken, counted before the slow page read so concurrent failures cannot all pass the cap. */
  private reserved = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private readonly consoleErrors = new WeakMap<Page, string[]>();

  constructor(
    private readonly shardIndex: number,
    private readonly directory = resolve(process.cwd(), 'test-results/load-shards')
  ) {}

  /** Remember the latest console errors of a page, for the snapshot taken on failure. */
  watch(page: Page): void {
    const errors: string[] = [];
    this.consoleErrors.set(page, errors);
    page.on('console', message => {
      if (message.type() !== 'error') return;
      errors.push(redactPageText(message.text()).slice(0, MAX_CONSOLE_CHARS));
      if (errors.length > MAX_CONSOLE_ERRORS) errors.shift();
    });
  }

  /** Best effort: a snapshot that cannot be taken must never change the run's outcome. */
  async capture(page: Page, workload: string, route: string): Promise<void> {
    if (this.reserved >= MAX_PAGE_STATES_PER_SHARD) return;
    this.reserved += 1;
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
        })),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('snapshot timeout')), SNAPSHOT_TIMEOUT_MS)
        ),
      ]);
      this.states.push({
        workload,
        route: redactPageText(route),
        title: redactPageText(snapshot.title),
        headings: snapshot.headings.slice(0, 5).map(heading => redactPageText(heading)),
        textExcerpt: redactPageText(snapshot.text),
        dogCards: snapshot.dogCards,
        submitButtons: snapshot.submitButtons,
        online: snapshot.online,
        consoleErrors: [...(this.consoleErrors.get(page) ?? [])],
      });
      await this.write();
    } catch {
      // Evidence only. A snapshot that could not be taken frees its slot.
      this.reserved -= 1;
    }
  }

  /** One write at a time, each carrying every state taken so far. */
  private write(): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      await mkdir(this.directory, { recursive: true });
      await writeFile(
        resolve(this.directory, `shard-${this.shardIndex}-page-states.json`),
        `${JSON.stringify(this.states, null, 2)}\n`
      );
    });
    return this.writeChain;
  }
}
