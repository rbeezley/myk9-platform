import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import type { TitleProgressResult } from '@/services/titleEngine';
import TitleProgressCard from './TitleProgressCard';

const progress: TitleProgressResult = {
  titleId: 'nnch',
  abbreviation: 'NNCH',
  fullName: 'Novice Champion',
  titleType: 'champion',
  sportTemplateId: 'ukc',
  earnedLegs: 3,
  requiredLegs: 12,
  percentage: 25,
  isEarned: false,
  earnedDate: null,
  requiredElementTitles: [],
  earnedElementTitles: [],
  prerequisiteMet: true,
  isSuperseded: false,
  legs: [],
  elementProgress: [
    { element: 'Container', earned: 3, required: 3 },
    { element: 'Interior', earned: 0, required: 3 },
  ],
  sortOrder: 300,
};

describe('TitleProgressCard', () => {
  it('shows where each element of a champion title stands (MYK9-3388)', () => {
    render(<TitleProgressCard progress={progress} />);
    expect(screen.getByText(/Container 3\/3, Interior 0\/3/)).toBeInTheDocument();
  });
});
