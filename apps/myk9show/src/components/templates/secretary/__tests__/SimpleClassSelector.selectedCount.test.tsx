import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';

import { SimpleClassSelector } from '../SimpleClassSelector';
import type { ClassTemplate } from '@/types/template.types';

const TEMPLATE = {
  id: 'tpl-1',
  name: 'AKC Scent Work',
  classDefinitions: [{ className: 'Container Novice A', element: 'Container', level: 'Novice' }],
} as unknown as ClassTemplate;

describe('SimpleClassSelector selection count (MYK9-3903)', () => {
  it('never sits inside the search box, where it covered the prompt and query on phones', () => {
    render(
      <SimpleClassSelector
        template={TEMPLATE}
        selectedClasses={TEMPLATE.classDefinitions!}
        onSelectionChange={vi.fn()}
      />
    );

    const searchBox = screen.getByPlaceholderText('Search classes...').parentElement!;
    expect(searchBox).not.toContainElement(screen.getByText('1 selected'));
  });
});
