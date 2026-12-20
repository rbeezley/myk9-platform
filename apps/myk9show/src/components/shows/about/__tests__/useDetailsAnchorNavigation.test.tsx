import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { useDetailsAnchorNavigation } from '../useDetailsAnchorNavigation';

function Probe() {
  const { hash, navigationKey } = useDetailsAnchorNavigation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="hash">{hash}</output>
      <output data-testid="key">{navigationKey}</output>
      <button type="button" onClick={() => navigate('/shows/s1/about?tool=access-codes')}>
        open tool
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        back
      </button>
      <button type="button" onClick={() => navigate('/shows/s1/about', { replace: true })}>
        close tool
      </button>
      <button type="button" onClick={() => navigate('/shows/s1/about#setup-publish')}>
        publish link
      </button>
    </>
  );
}

const hash = () => screen.getByTestId('hash').textContent;
const key = () => screen.getByTestId('key').textContent;

describe('useDetailsAnchorNavigation (MYK9-3253)', () => {
  it('ignores opening a tool and closing it with Back, so the page does not jump to the old anchor', () => {
    render(<Probe />, { initialRoute: '/shows/s1/about#details-withdrawal-policy' });
    const firstKey = key();
    expect(hash()).toBe('#details-withdrawal-policy');

    fireEvent.click(screen.getByRole('button', { name: 'open tool' }));
    expect(hash()).toBe('#details-withdrawal-policy');
    expect(key()).toBe(firstKey);

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'back' }));
    });
    expect(hash()).toBe('#details-withdrawal-policy');
    expect(key()).toBe(firstKey);
  });

  it('ignores closing a tool with Escape or Close (a replace that drops the hash), then follows the next anchor link', () => {
    render(<Probe />, { initialRoute: '/shows/s1/about#details-withdrawal-policy' });
    const firstKey = key();

    fireEvent.click(screen.getByRole('button', { name: 'open tool' }));
    fireEvent.click(screen.getByRole('button', { name: 'close tool' }));
    expect(hash()).toBe('#details-withdrawal-policy');
    expect(key()).toBe(firstKey);

    // The tool is closed again, so the next link is a real anchor navigation.
    fireEvent.click(screen.getByRole('button', { name: 'publish link' }));
    expect(hash()).toBe('#setup-publish');
    expect(key()).not.toBe(firstKey);
  });

  it('treats any other navigation, a repeat anchor link included, as a new one', () => {
    render(<Probe />, { initialRoute: '/shows/s1/about#setup-publish' });
    const firstKey = key();
    fireEvent.click(screen.getByRole('button', { name: 'publish link' }));
    expect(hash()).toBe('#setup-publish');
    expect(key()).not.toBe(firstKey);
  });
});
