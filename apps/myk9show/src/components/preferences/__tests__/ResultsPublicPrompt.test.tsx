import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';

interface ProfileState {
  profile: {
    id: string;
    results_public: boolean;
    results_public_prompt_answered_at: string | null;
    person?: { id: string; first_name: string; last_name: string };
  } | null;
  profileSettled: boolean;
  answerResultsPublicPrompt: ReturnType<typeof vi.fn>;
  isAnsweringResultsPublicPrompt: boolean;
}

const profileState = vi.hoisted(
  () =>
    ({
      profile: null,
      profileSettled: true,
      answerResultsPublicPrompt: vi.fn(),
      isAnsweringResultsPublicPrompt: false,
    }) as ProfileState
);
const showState = vi.hoisted(() => ({
  data: { resultsPrivate: false } as { resultsPrivate: boolean } | undefined,
}));
const networkState = vi.hoisted(() => ({ isOnline: true }));

vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: () => profileState }));
vi.mock('@/hooks/queries/useShowSettingsDatabase', () => ({
  useShowSettings: () => showState,
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => networkState.isOnline }));

import { ResultsPublicPrompt, type ResultsPublicPromptProps } from '../ResultsPublicPrompt';

const baseProps: ResultsPublicPromptProps = {
  showId: 'show-1',
  dogName: 'Scout',
  className: 'Container Novice A',
  placement: 1,
  isReleased: true,
  isPreliminary: false,
};

describe('ResultsPublicPrompt (MYK9-1944)', () => {
  beforeEach(() => {
    profileState.profile = {
      id: 'profile-1',
      results_public: false,
      results_public_prompt_answered_at: null,
      person: { id: 'person-sam', first_name: 'Sam', last_name: 'Owner' },
    };
    profileState.profileSettled = true;
    profileState.answerResultsPublicPrompt.mockReset().mockResolvedValue('2026-11-18T00:00:00Z');
    showState.data = { resultsPrivate: false };
    networkState.isOnline = true;
  });

  // MYK9-2709: before the judge initials, the placement reads preliminary.
  it('says the placement is preliminary until the judge initials', () => {
    render(<ResultsPublicPrompt {...baseProps} isPreliminary />);
    expect(
      screen.getByText(
        'Scout placed 1st (preliminary) in Container Novice A. Show your results publicly?'
      )
    ).toBeInTheDocument();
  });

  it('asks when the dog placed, the class is released and the setting is off', () => {
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(
      screen.getByText('Scout placed 1st in Container Novice A. Show your results publicly?')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This shows all your dogs' results publicly, at every show. You can change it in your account."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show publicly' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep private' })).toBeInTheDocument();
  });

  it('does not ask when the setting is already on', () => {
    profileState.profile = {
      id: 'profile-1',
      results_public: true,
      results_public_prompt_answered_at: null,
    };
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it.each([null, undefined, 0])('does not ask when the dog did not place (%s)', placement => {
    render(<ResultsPublicPrompt {...baseProps} placement={placement} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('does not ask before the class is released', () => {
    render(<ResultsPublicPrompt {...baseProps} isReleased={false} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('does not ask for a show the club keeps private', () => {
    showState.data = { resultsPrivate: true };
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('does not ask while the show setting is unknown', () => {
    showState.data = undefined;
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('does not ask again once answered on any device', () => {
    profileState.profile = {
      id: 'profile-1',
      results_public: false,
      results_public_prompt_answered_at: '2026-11-01T00:00:00Z',
    };
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('does not ask before the profile has loaded', () => {
    profileState.profileSettled = false;
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('Show publicly answers yes and tells the exhibitor a co-owner or handler can still keep it private', async () => {
    const user = userEvent.setup();
    render(<ResultsPublicPrompt {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Show publicly' }));
    expect(profileState.answerResultsPublicPrompt).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('results-public-note')).toHaveTextContent(
      /If a co-owner or handler on this entry hasn't turned this on/
    );
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('Show publicly says nothing was made public when another device answered first', async () => {
    profileState.answerResultsPublicPrompt.mockResolvedValue(null);
    const user = userEvent.setup();
    render(<ResultsPublicPrompt {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Show publicly' }));
    expect(profileState.answerResultsPublicPrompt).toHaveBeenCalledWith(true);
    expect(screen.queryByTestId('results-public-note')).not.toBeInTheDocument();
  });

  it('Keep private answers no and leaves nothing behind', async () => {
    const user = userEvent.setup();
    render(<ResultsPublicPrompt {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Keep private' }));
    expect(profileState.answerResultsPublicPrompt).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId('results-public-note')).not.toBeInTheDocument();
  });

  it('is not offered while offline', () => {
    networkState.isOnline = false;
    render(<ResultsPublicPrompt {...baseProps} />);
    expect(screen.queryByTestId('results-public-prompt')).not.toBeInTheDocument();
  });

  it('keeps the question and says nothing was saved when the connection drops mid-tap', async () => {
    const user = userEvent.setup();
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get');
    profileState.answerResultsPublicPrompt.mockImplementation(async () => {
      onLine.mockReturnValue(false);
      throw new Error('Failed to fetch');
    });
    render(<ResultsPublicPrompt {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Show publicly' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/offline, so this was not saved/);
    expect(screen.getByTestId('results-public-prompt')).toBeInTheDocument();
    expect(screen.queryByTestId('results-public-note')).not.toBeInTheDocument();
    onLine.mockRestore();
  });

  async function sayYes(props: Partial<ResultsPublicPromptProps>) {
    const user = userEvent.setup();
    render(<ResultsPublicPrompt {...baseProps} {...props} />);
    await user.click(screen.getByRole('button', { name: 'Show publicly' }));
    return screen.getByTestId('results-public-note');
  }

  it('a typed-in handler (no handler_id) is never named: the result is now public', async () => {
    const note = await sayYes({
      handlerName: 'Casey Morgan',
      handlerId: null,
      ownerId: 'person-sam',
      coOwnerId: null,
    });
    expect(note).toHaveTextContent('Your results are now public, including this one.');
    expect(note).not.toHaveTextContent('Casey Morgan');
    expect(note).not.toHaveTextContent(/co-owner|everyone on the entry/);
  });

  it('a linked handler who is not the viewer is named', async () => {
    const note = await sayYes({
      handlerName: 'Pat Handler',
      handlerId: 'person-pat',
      ownerId: 'person-sam',
      coOwnerId: null,
    });
    expect(note).toHaveTextContent(
      'This result shows publicly only once everyone on the entry has turned this on, including Pat Handler.'
    );
  });

  it('the viewer as the linked handler is not someone else', async () => {
    const note = await sayYes({
      handlerName: 'Sam Owner',
      handlerId: 'person-sam',
      ownerId: 'person-sam',
      coOwnerId: null,
    });
    expect(note).toHaveTextContent('including this one.');
  });

  it('a linked co-owner is waited for but not named', async () => {
    const note = await sayYes({
      handlerId: null,
      ownerId: 'person-sam',
      coOwnerId: 'person-lee',
    });
    expect(note).toHaveTextContent(
      'This result shows publicly only once everyone on the entry has turned this on.'
    );
    expect(note).not.toHaveTextContent('including');
  });

  it('a row that carries no ids hedges and never asserts', async () => {
    const note = await sayYes({ handlerName: 'Sam Owner' });
    expect(note).toHaveTextContent(
      "If a co-owner or handler on this entry hasn't turned this on, this result stays private until they do."
    );
  });

  it('a row that carries the dog people but not the handler id hedges', async () => {
    const note = await sayYes({
      ownerId: 'person-sam',
      coOwnerId: null,
      handlerName: 'Pat Handler',
    });
    expect(note).toHaveTextContent(/If a co-owner or handler on this entry/);
    expect(note).not.toHaveTextContent('including');
  });

  it('a row that carries a handler but not the dog owner or co-owner hedges', async () => {
    const note = await sayYes({ handlerId: null, handlerName: 'Casey Morgan' });
    expect(note).toHaveTextContent(/If a co-owner or handler on this entry/);
    expect(note).not.toHaveTextContent('Casey Morgan');
  });
});
