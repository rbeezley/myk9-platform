import { describe, expect, it } from 'vitest';
import { retypeTrialsForOrganization } from './wizardStore.trialType';

const trials = [{ trialType: 'Agility' }, { trialType: 'scent_work' }, {}];

const from = (organization: string) => ({ trials, show: { organization } });

describe('retypeTrialsForOrganization (MYK9-3502)', () => {
  it('moves a sport the new organization does not offer to its default', () => {
    expect(retypeTrialsForOrganization(from('UKC'), 'AKC')).toEqual([
      { trialType: 'Scent Work' },
      { trialType: 'scent_work' },
      {},
    ]);
  });

  it('leaves trials alone when the organization does not change', () => {
    expect(retypeTrialsForOrganization(from('AKC'), 'AKC')).toBe(trials);
    expect(retypeTrialsForOrganization(from('AKC'), undefined)).toBe(trials);
  });
});
