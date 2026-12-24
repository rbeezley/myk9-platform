import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { WelcomeSection } from '../sections/WelcomeSection';

const BASE = { trialChairName: null, trialChairTitle: null };

describe('Gazette WelcomeSection', () => {
  it('keeps each paragraph of the welcome, under a drop cap', () => {
    const { container } = render(
      <WelcomeSection
        {...BASE}
        welcomeText={'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.'}
      />
    );
    const paragraphs = container.querySelectorAll('.gz-columns p');
    expect([...paragraphs].map(p => p.textContent)).toEqual([
      'First paragraph.',
      'Second paragraph.',
      'Third paragraph.',
    ]);
    expect(container.querySelector('.gz-dropcap')).toHaveTextContent('F');
  });

  it('signs it only when there is a chair, and prints nothing without a welcome', () => {
    const signed = render(
      <WelcomeSection welcomeText="Come." trialChairName="Sam" trialChairTitle="Trial Chair" />
    );
    expect(signed.container).toHaveTextContent('Sam, Trial Chair');
    signed.unmount();
    const none = render(<WelcomeSection {...BASE} welcomeText={null} />);
    expect(none.container.querySelector('#welcome')).toBeNull();
  });
});
