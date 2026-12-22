import { useEffect, useState } from 'react';
import { Check, Circle, Loader2, PawPrint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { cn } from '@/lib/utils';
import { FIRST_DOWNLOAD_BATCHES, expediteFirstDownload, markSavedData } from './firstDownload';
import './first-download.css';

// Carried over from myK9Q's splash screen (owner, 2026-12-22).
export const SPLASH_LINES = [
  'Polishing the trophies...',
  'Ensuring this data is Best in Show...',
  'Grooming the database...',
  'Stacking the entries just right...',
  'Preparing the ring...',
  'Checking the armbands...',
  'Warming up the judges...',
];
export const LINE_MS = 2_500;
export const SLOW_AFTER_MS = 20_000;
export const READY_HOLD_MS = 3_000;

/** INTENT: calm and honest. Progress is real (a step ticks when its tables are saved), and the
 * copy never promises entries, which are saved only when a show is opened. */
export function FirstDownloadScreen({ onOpen }: { onOpen: () => void }) {
  const { status, triggerSync } = useReplicationSync();
  const [line, setLine] = useState(0);
  const [slow, setSlow] = useState(false);

  const saved = FIRST_DOWNLOAD_BATCHES.map(batch =>
    batch.tables.every(table => status.tablesStatus[table] === 'success')
  );
  const done = saved.filter(Boolean).length;
  const broken = FIRST_DOWNLOAD_BATCHES.map(batch =>
    batch.tables.some(table => status.tablesStatus[table] === 'error')
  );
  // A failed step does not stop the ones after it.
  const current = saved.findIndex((isSaved, i) => !isSaved && !broken[i]);
  const ready = done === saved.length;
  // `status.error` covers a pass that failed before any table was asked.
  const failed = !ready && !status.isSyncing && (!!status.error || broken.includes(true));

  useEffect(() => {
    const lines = setInterval(() => setLine(i => (i + 1) % SPLASH_LINES.length), LINE_MS);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearInterval(lines);
      clearTimeout(slowTimer);
    };
  }, []);

  useEffect(() => {
    if (!ready) return undefined;
    markSavedData();
    const timer = setTimeout(onOpen, READY_HOLD_MS);
    return () => clearTimeout(timer);
  }, [ready, onOpen]);

  const retry = () => {
    expediteFirstDownload();
    void triggerSync();
  };

  let title = 'Getting your show ready';
  // Entries are saved per show, when it is opened, so this screen must not promise them.
  let why = 'Saving the basics on this device so the app opens without wifi.';
  if (ready) {
    title = 'Ready';
    why = 'Open your show while you still have signal to save its entries too.';
  } else if (failed) {
    title = 'We could not get everything';
    why = 'Check your connection and try again.';
  } else if (slow) {
    why = 'This is taking a little longer than usual.';
  }
  const working = !ready && !failed;

  return (
    <main
      data-testid="first-download-screen"
      className="mx-auto flex min-h-screen w-full max-w-sm flex-col items-center px-6 py-10 text-center"
    >
      <img
        src="/brand-mark-primary.svg"
        alt=""
        width={72}
        height={72}
        className={cn(working && 'first-download-mark')}
      />
      <div className="first-download-paws mt-2 flex h-6 gap-3" aria-hidden="true">
        {working &&
          [0, 1, 2, 3, 4].map(i => (
            <PawPrint
              key={i}
              className={cn(
                'first-download-paw h-5 w-5 fill-current text-primary',
                i % 2 ? 'translate-y-1 rotate-[100deg]' : '-translate-y-1 rotate-[80deg]'
              )}
              style={{ animationDelay: `${i * 0.32 - 2.4}s` }}
            />
          ))}
      </div>
      <h1 className="mt-4 font-serif text-2xl font-semibold text-foreground">{title}</h1>
      <p className="mt-2 text-base text-foreground">{why}</p>
      <p className="mt-3 min-h-6 text-base italic text-muted-foreground" aria-hidden="true">
        {working && !slow ? SPLASH_LINES[line] : ''}
      </p>

      <div className="mt-4 flex w-full gap-1.5" aria-hidden="true">
        {saved.map((_, i) => (
          <span
            key={i}
            className={cn('h-2 flex-1 rounded-full', i < done ? 'bg-primary' : 'bg-border')}
          />
        ))}
      </div>
      <p className="mt-2 self-start text-base font-semibold" role="status">
        {done} of {saved.length} done
      </p>
      <ul className="mt-1 w-full text-left">
        {FIRST_DOWNLOAD_BATCHES.map((batch, i) => {
          const now = working && i === current;
          return (
            <li key={batch.label} className="flex items-center gap-3 py-2 text-base">
              {saved[i] ? (
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success"
                  role="img"
                  aria-label="Saved"
                >
                  <Check className="h-3.5 w-3.5 text-background" aria-hidden="true" />
                </span>
              ) : now ? (
                <Loader2
                  className="h-5 w-5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className={cn(!saved[i] && !now && 'text-muted-foreground')}>
                {batch.label}
                {now && <span className="block text-sm text-primary">Downloading now</span>}
                {broken[i] && !saved[i] && (
                  <span className="block text-sm text-destructive">Not saved yet</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {!ready && (slow || failed) && (
        <div className="mt-6 flex w-full flex-col gap-3">
          {!failed && (
            <p className="text-base text-muted-foreground">
              You can open the app now. Some information may be missing until the download finishes.
            </p>
          )}
          {failed && (
            <Button size="lg" className="min-h-12 w-full" onClick={retry}>
              Try again
            </Button>
          )}
          <Button size="lg" variant="outline" className="min-h-12 w-full" onClick={onOpen}>
            Open now
          </Button>
        </div>
      )}
    </main>
  );
}
