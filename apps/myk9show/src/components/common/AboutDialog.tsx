import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, Globe, Loader2, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog/dialog';
import { formattedBuildLabel } from '@/config/appVersion';
import {
  applyPwaUpdate,
  checkForPwaUpdateResult,
  onUpdateAvailable,
} from '@/services/pwa/pwaUpdate';

interface AboutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type UpdateStatus =
  'idle' | 'checking' | 'up-to-date' | 'unavailable' | 'offline' | 'update-available' | 'updating';

export const AboutDialog: React.FC<AboutDialogProps> = ({ open, onOpenChange }) => {
  const [status, setStatus] = useState<UpdateStatus>('idle');

  // Bumped on every check and on close, so a slow check that finishes after the
  // dialog closed (or after a newer check started) cannot overwrite the status.
  const checkRunRef = useRef(0);
  const runCheck = useCallback(async () => {
    const run = ++checkRunRef.current;
    // A check cannot reach the server offline; saying "up to date" would be a guess.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }
    setStatus('checking');
    const result = await checkForPwaUpdateResult();
    if (run !== checkRunRef.current) return;
    setStatus(
      result === 'available'
        ? 'update-available'
        : result === 'current'
          ? 'up-to-date'
          : 'unavailable'
    );
  }, []);

  // "Check again" unmounts while the check runs; put keyboard focus back on the new one.
  const retryRef = useRef<HTMLButtonElement>(null);
  const refocusRetryRef = useRef(false);

  const retryCheck = useCallback(() => {
    refocusRetryRef.current = document.activeElement === retryRef.current;
    void runCheck();
  }, [runCheck]);

  useEffect(() => {
    if (
      (status === 'up-to-date' || status === 'unavailable' || status === 'offline') &&
      refocusRetryRef.current
    ) {
      refocusRetryRef.current = false;
      retryRef.current?.focus();
    }
  }, [status]);

  // Subscribe to update events while the dialog is open so the row reflects live state,
  // then check for an update automatically (INTENT: opening About answers "am I current?"
  // without a tap, and the answer stays on screen).
  useEffect(() => {
    if (!open) return;
    const unsubscribe = onUpdateAvailable(() => {
      checkRunRef.current++;
      setStatus('update-available');
    });

    const start = async () => {
      const run = checkRunRef.current + 1;
      // An update that is already waiting needs no network check.
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (checkRunRef.current >= run) return;
          if (reg?.waiting) {
            checkRunRef.current = run;
            setStatus('update-available');
            return;
          }
        } catch {
          /* fall through to a normal check */
        }
      }
      if (checkRunRef.current >= run) return;
      await runCheck();
    };
    void start();

    return () => {
      checkRunRef.current++;
      unsubscribe();
      setStatus('idle');
    };
  }, [open, runCheck]);

  const handleApply = useCallback(async () => {
    // The updater does nothing offline; say so instead of spinning forever.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }
    setStatus('updating');
    await applyPwaUpdate();
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="items-center text-center">
          <div className="mx-auto mb-2 h-20 w-20 p-1">
            <img
              src="/brand-mark-primary-72.png"
              srcSet="/brand-mark-primary-72.png 1x, /brand-mark-primary-144.png 2x, /brand-mark-primary-216.png 3x"
              alt="myK9Show logo"
              width="72"
              height="72"
              className="h-full w-full object-contain"
            />
          </div>
          <DialogTitle className="text-2xl font-bold text-center">myK9Show</DialogTitle>
          <DialogDescription className="text-primary font-semibold tracking-wide text-center">
            Show Management
          </DialogDescription>
        </DialogHeader>

        <div className="text-center space-y-1">
          <p className="text-sm text-muted-foreground">Build: {formattedBuildLabel}</p>
        </div>

        <UpdateRow
          status={status}
          onCheck={runCheck}
          onRetry={retryCheck}
          retryRef={retryRef}
          onApply={handleApply}
        />

        {/* Links */}
        <a
          href="https://myk9t.com"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 px-4 py-3 bg-muted rounded-lg text-primary text-sm font-medium hover:bg-accent transition-colors"
        >
          <Globe className="h-5 w-5" />
          <span>Visit myk9t.com</span>
        </a>

        {/* Copyright */}
        <div className="pt-3 border-t text-center">
          <p className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} myK9T. All rights reserved.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};

interface UpdateRowProps {
  status: UpdateStatus;
  onCheck: () => void;
  onRetry: () => void;
  retryRef: React.Ref<HTMLButtonElement>;
  onApply: () => void;
}

const UpdateRow: React.FC<UpdateRowProps> = ({ status, onCheck, onRetry, retryRef, onApply }) => {
  if (status === 'update-available' || status === 'updating') {
    const updating = status === 'updating';
    return (
      <button
        type="button"
        disabled={updating}
        onClick={onApply}
        className="flex w-full items-center justify-center gap-2 px-4 py-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-70"
      >
        {updating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Updating…
          </>
        ) : (
          <>
            <RefreshCw className="h-4 w-4" />
            Update Now
          </>
        )}
      </button>
    );
  }

  if (status === 'up-to-date' || status === 'unavailable' || status === 'offline') {
    return (
      <div
        role="status"
        className="flex w-full items-center justify-center gap-2 px-4 py-3 rounded-lg bg-muted text-sm font-medium text-muted-foreground"
      >
        {status === 'offline' ? (
          "Can't check while offline"
        ) : status === 'unavailable' ? (
          "Couldn't check for updates"
        ) : (
          <>
            <CheckCircle className="h-4 w-4 text-emerald-500" />
            You're up to date
          </>
        )}
        <button
          type="button"
          ref={retryRef}
          onClick={onRetry}
          className="ml-1 min-h-11 min-w-11 rounded px-2 py-1 text-xs font-normal underline underline-offset-2 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          Check again
        </button>
      </div>
    );
  }

  const checking = status === 'checking';
  return (
    <button
      type="button"
      disabled={checking}
      onClick={onCheck}
      className="flex w-full items-center justify-center gap-2 px-4 py-3 rounded-lg bg-muted text-sm font-medium text-foreground hover:bg-accent transition-colors disabled:opacity-70"
    >
      {checking ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking…
        </>
      ) : (
        <>
          <RefreshCw className="h-4 w-4" />
          Check for updates
        </>
      )}
    </button>
  );
};
