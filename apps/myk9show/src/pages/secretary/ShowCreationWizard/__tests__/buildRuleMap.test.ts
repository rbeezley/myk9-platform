import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Organization, TrialType, type ClassTemplate } from '@/types/template.types';
import type { SportClassRuleRow } from '@/types/sport-template-types';
import { useTemplateStore } from '@/store/templateStore';
import { fetchClassRulesForTemplate } from '@/services/sportTemplateService';
import { buildRuleMap, classesThisSaveWrites, type RuleLookupClass } from '../buildRuleMap';

vi.mock('@/services/sportTemplateService', () => ({
  fetchClassRulesForTemplate: vi.fn(),
  fetchAllSportTemplatesWithRules: vi.fn().mockResolvedValue([]),
}));

const interior = { element: 'Interior', level: 'Excellent', area_count: 2 } as SportClassRuleRow;

const interiorClass: RuleLookupClass = {
  templateId: 'official',
  className: 'Interior Excellent',
  triple: { registryId: 'AKC', element: 'Interior', level: 'Excellent', section: '' },
};

const template = (id: string, ruleRows?: SportClassRuleRow[]) =>
  ({
    id,
    organization: Organization.AKC,
    trialType: TrialType.SCENT_WORK,
    ruleRows,
  }) as ClassTemplate;

beforeEach(() => {
  vi.mocked(fetchClassRulesForTemplate).mockReset().mockRejectedValue(new TypeError('offline'));
  useTemplateStore.setState({ templates: [] });
});

describe('buildRuleMap (MYK9-3755)', () => {
  it('uses the rules saved on the device when the server cannot be reached', async () => {
    useTemplateStore.setState({ templates: [template('official', [interior])] });

    const rules = await buildRuleMap([interiorClass]);

    expect(rules.get('official|Interior|Excellent')).toBe(interior);
  });

  it('finds the rule by class identity for the built-in fallback template', async () => {
    vi.mocked(fetchClassRulesForTemplate).mockResolvedValue([]);
    useTemplateStore.setState({
      templates: [template('built-in'), template('official', [interior])],
    });

    const rules = await buildRuleMap([{ ...interiorClass, templateId: 'built-in' }]);

    expect(rules.get('built-in|Interior|Excellent')).toBe(interior);
  });

  it('finds the rule for a clone that holds no template id', async () => {
    useTemplateStore.setState({ templates: [template('official', [interior])] });

    const rules = await buildRuleMap([{ ...interiorClass, templateId: '' }]);

    expect(rules.get('|Interior|Excellent')).toBe(interior);
  });

  it('refuses a class the loaded rules do not cover', async () => {
    vi.mocked(fetchClassRulesForTemplate).mockResolvedValue([interior]);

    await expect(
      buildRuleMap([
        interiorClass,
        {
          ...interiorClass,
          className: 'Buried Master',
          triple: { ...interiorClass.triple, element: 'Buried', level: 'Master' },
        },
      ])
    ).rejects.toThrow('rulebook settings for Buried Master');
  });
});

describe('classesThisSaveWrites', () => {
  const classes = [
    { trialId: 'stored', sourceIndex: 0, ...interiorClass },
    { trialId: 'new', sourceIndex: 0, ...interiorClass },
  ];
  const existing = [{ id: 'stored', showId: 'show-1' }];

  it('keeps every selection for a new show and for add-classes', () => {
    expect(classesThisSaveWrites(classes, undefined, existing)).toHaveLength(2);
    expect(
      classesThisSaveWrites(classes, { showId: 'show-1', mode: 'add-classes' }, existing)
    ).toHaveLength(2);
  });

  it('skips stored trials in other edit modes, so their classes cannot block the save', () => {
    expect(
      classesThisSaveWrites(classes, { showId: 'show-1', mode: 'add-trials' }, existing)
    ).toEqual([classes[1]]);
  });
});
