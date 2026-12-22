import { describe, it, expect, beforeEach } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import { DogsSplitLayout } from '../DogsSplitLayout';

const renderSplit = (detail: React.ReactNode = <p>the dog</p>, path = '/dogs/d1') =>
  render(
    <Routes>
      <Route
        path="/dogs/:id?"
        element={
          <DogsSplitLayout
            id="dogs-test"
            listLabel="Dog list"
            detailLabel="Dog details"
            listHeader={hideButton => <div>{hideButton}</div>}
            list={<p>the list</p>}
            detail={detail}
          />
        }
      />
    </Routes>,
    { initialRoute: path }
  );

describe('DogsSplitLayout (MYK9-3358)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockViewportWidth(1280);
  });

  it('hides the list and brings it back, moving focus to the control that is left', () => {
    renderSplit();
    fireEvent.click(screen.getByRole('button', { name: 'Hide list' }));
    expect(screen.queryByText('the list')).not.toBeInTheDocument();
    expect(screen.getByText('the dog')).toBeInTheDocument();

    const show = screen.getByRole('button', { name: 'Show list' });
    expect(show).toHaveFocus();
    fireEvent.click(show);
    expect(screen.getByText('the list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide list' })).toHaveFocus();
  });

  it('offers no Hide on a phone, where the list and the dog are separate pages', () => {
    mockViewportWidth(390);
    renderSplit();
    expect(screen.queryByRole('button', { name: /hide list|show list/i })).not.toBeInTheDocument();
  });

  it('offers no Hide when there is no open dog beside the list', () => {
    renderSplit(null);
    expect(screen.queryByRole('button', { name: /hide list|show list/i })).not.toBeInTheDocument();
  });

  it('keeps a folded list in view once no dog is open, only the prompt beside it', () => {
    localStorage.setItem('view-pref-dogs-pane', 'folded');
    renderSplit(<p>Select a dog</p>, '/dogs');
    expect(screen.getByText('the list')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hide list|show list/i })).not.toBeInTheDocument();
  });
});
