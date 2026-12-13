/**
 * DogRegistryList: a dog card's registrations under one divider, each number readable (14px mono)
 * and one tap from the clipboard. The My Dogs cards use this; the dog's own rail keeps
 * `DogRegistryTable`.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { DogCardRegistryModel } from './dogRegistryModel';

interface DogRegistryListProps {
  registry: DogCardRegistryModel;
}

const CONFIRMATION_MS = 2000;

const CopyNumberButton: React.FC<{ org: string; number: string }> = ({ org, number }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
    } catch {
      // Clipboard API refused (an insecure context): the number is still select-on-tap above.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), CONFIRMATION_MS);
  };

  const Icon = copied ? Check : Copy;
  return (
    // `relative z-10` keeps the button above the card's stretched link. The 44px target is
    // pulled back into the row with negative margins so a registry row stays compact.
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${org} registration number`}
      className="relative z-10 -my-2.5 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className={`h-4 w-4 ${copied ? 'text-success' : ''}`} aria-hidden="true" />
      <span role="status" className="sr-only">
        {copied ? `${org} number copied` : ''}
      </span>
    </button>
  );
};

export const DogRegistryList: React.FC<DogRegistryListProps> = ({ registry }) => {
  if (registry.rows.length === 0) return null;

  return (
    <dl className="m-0 border-t border-border pt-1.5">
      {registry.rows.map((row, i) => (
        <div
          key={`${row.org}-${row.number ?? i}`}
          className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-2 py-1.5"
        >
          <dt className="text-sm font-semibold uppercase text-muted-foreground">{row.org}</dt>
          <dd className="m-0 flex min-w-0 items-center justify-end gap-1">
            <span className="relative z-10 min-w-0 select-all font-mono text-sm text-foreground [overflow-wrap:anywhere]">
              {row.number ?? '—'}
            </span>
            {row.number && <CopyNumberButton org={row.org} number={row.number} />}
          </dd>
          {registry.breedVaries && (
            <dd className="col-start-2 m-0 min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {row.breed ?? '—'}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
};

export default DogRegistryList;
