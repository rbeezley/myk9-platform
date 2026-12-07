/**
 * One action in flight per notice (MYK9-2359), with one exception (MYK9-2609): Discard may
 * overtake a pending Try again. Discard cancels it, waits for it to settle (an aborted retry
 * settles at once and never requeues afterwards), then runs. The overtaken Try again does not
 * touch the notice, so Discard alone says how it ended. Try again is off while either runs;
 * Discard is off only while a Discard runs.
 */
type RunningAction = {
  kind: 'tryAgain' | 'discard' | 'choice';
  cancel: AbortController;
  settled: Promise<void>;
};

const running = new Map<string, RunningAction>();
const busyListeners = new Set<() => void>();

function notify(): void {
  busyListeners.forEach(listener => listener());
}

async function run(
  noticeId: string,
  kind: RunningAction['kind'],
  before: Promise<void> | undefined,
  work: (cancel: AbortSignal) => Promise<void>
): Promise<void> {
  const cancel = new AbortController();
  let release!: () => void;
  const entry: RunningAction = {
    kind,
    cancel,
    settled: new Promise<void>(resolve => {
      release = resolve;
    }),
  };
  running.set(noticeId, entry);
  notify();
  try {
    if (before) await before;
    await work(cancel.signal);
  } finally {
    if (running.get(noticeId) === entry) running.delete(noticeId);
    release();
    notify();
  }
}

/** Run Try again unless this notice already has an action running. `work` must stop on `cancel`. */
export async function runTryAgain(
  noticeId: string,
  work: (cancel: AbortSignal) => Promise<void>
): Promise<void> {
  if (running.has(noticeId)) return;
  await run(noticeId, 'tryAgain', undefined, work);
}

/** Run Discard, cancelling a pending Try again first; ignored while a Discard already runs. */
export async function runDiscard(noticeId: string, work: () => Promise<void>): Promise<void> {
  const pending = running.get(noticeId);
  if (pending?.kind === 'discard') return;
  pending?.cancel.abort();
  await run(noticeId, 'discard', pending?.settled, () => work());
}

/** Run a conflict notice's choice (MYK9-2357); both buttons are off until it settles. */
export async function runChoice(noticeId: string, work: () => Promise<void>): Promise<void> {
  if (running.has(noticeId)) return;
  await run(noticeId, 'choice', undefined, () => work());
}

export function subscribeNoticeBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}

/** Whether the notice's `action` (Try again) or `cancel` (Discard) button is off; a conflict
 *  choice turns both off. */
export function isNoticeBusy(noticeId: string | undefined, kind: 'action' | 'cancel'): boolean {
  if (noticeId === undefined) return false;
  const current = running.get(noticeId);
  if (!current) return false;
  return kind === 'action' || current.kind !== 'tryAgain';
}
