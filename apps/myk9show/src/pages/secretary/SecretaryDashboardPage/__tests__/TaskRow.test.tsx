import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import { TaskRow } from '../TaskRow';
import { TaskAddForm } from '../TaskAddForm';
import type { SecretaryTask } from '../types';

const makeTask = (overrides: Partial<SecretaryTask> = {}): SecretaryTask => ({
  id: 'task-1',
  clubId: 'club-1',
  showId: null,
  title: 'Call vet about Wednesday',
  status: 'todo',
  priority: 'high',
  dueDate: new Date().toISOString().slice(0, 10),
  createdBy: 'user-1',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
});

describe('TaskRow', () => {
  it('renders the task title', () => {
    render(<TaskRow task={makeTask()} onToggleDone={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('Call vet about Wednesday')).toBeInTheDocument();
  });

  it('calls onToggleDone when checkbox is clicked', () => {
    const onToggle = vi.fn();
    render(<TaskRow task={makeTask()} onToggleDone={onToggle} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onToggle).toHaveBeenCalledWith('task-1');
  });

  it('shows strikethrough for done tasks', () => {
    const { container } = render(
      <TaskRow task={makeTask({ status: 'done' })} onToggleDone={vi.fn()} onDelete={vi.fn()} />
    );
    expect(container.querySelector('.line-through')).toBeInTheDocument();
  });

  it('saves an edit without moving the task to another show', () => {
    const onUpdate = vi.fn();
    render(
      <TaskRow
        task={makeTask({ showId: 'show-1' })}
        onToggleDone={vi.fn()}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText(/Edit "Call vet/i));
    fireEvent.click(screen.getByText('Save'));
    expect(onUpdate).toHaveBeenCalledWith(
      'task-1',
      expect.not.objectContaining({ showId: expect.anything() })
    );
  });
});

describe('TaskAddForm', () => {
  it('adds the task to its show', () => {
    const onAdd = vi.fn();
    render(<TaskAddForm clubId="club-1" showId="show-42" onAdd={onAdd} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Task title…'), {
      target: { value: 'Per-show task' },
    });
    fireEvent.click(screen.getByText('Add'));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Per-show task', showId: 'show-42', clubId: 'club-1' })
    );
  });
});
