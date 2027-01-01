/** MYK9-3040: "Needs review" beside a field the premium filled, until she changes it. */
import React from 'react';
import { useWizardStore } from '@/store/wizardStore';
import { pageHint } from './pageHint';
import type { PremiumFilled, PremiumShowKey } from './types';

const Tag: React.FC = () => (
  <span className="ml-2 rounded-md bg-warning/15 px-1.5 py-0.5 text-xs font-semibold text-warning">
    Needs review
  </span>
);

const source = ({ quote, page }: PremiumFilled) => `Read as \u201c${quote}\u201d.${pageHint(page)}`;

/** The fields among `fields` that still hold what the premium put there. */
function useUnchanged(fields: readonly PremiumShowKey[]): PremiumFilled[] {
  const record = useWizardStore(state => state.premiumImport);
  const show = useWizardStore(state => state.show);
  return (record?.filled ?? []).filter(
    filled => fields.includes(filled.key) && String(show?.[filled.key]) === filled.value
  );
}

export const PremiumTag: React.FC<{ field: PremiumShowKey }> = ({ field }) =>
  useUnchanged([field]).length > 0 ? <Tag /> : null;

/** The organization carries no quote: it comes from the premium as a whole. */
export const PremiumOrganizationTag: React.FC = () => {
  const read = useWizardStore(state => state.premiumImport?.organization);
  const organization = useWizardStore(state => state.show?.organization);
  return read && read === organization ? <Tag /> : null;
};

export const PremiumSource: React.FC<{ field: PremiumShowKey }> = ({ field }) => {
  const [filled] = useUnchanged([field]);
  return filled ? <p className="text-xs text-muted-foreground">{source(filled)}</p> : null;
};

/** For pickers that share a row: names each date, since no tag can sit on its label. */
export const PremiumDateSources: React.FC<{ fields: readonly PremiumShowKey[] }> = ({ fields }) => (
  <>
    {useUnchanged(fields).map(filled => (
      <p key={filled.key} className="mt-1 text-xs text-muted-foreground">
        {filled.label}
        <Tag /> {source(filled)}
      </p>
    ))}
  </>
);
