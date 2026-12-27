import { useState } from 'react';

interface TaskAddFormProps {
  clubId: string;
  showId: string;
  onAdd: (input: { title: string; showId: string; clubId: string; dueDate?: string }) => void;
  onCancel: () => void;
}

export function TaskAddForm({ clubId, showId, onAdd, onCancel }: TaskAddFormProps) {
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');

  function submit() {
    const trimmed = title.trim();
    if (!trimmed) return;
    onAdd({
      title: trimmed,
      showId,
      clubId,
      ...(dueDate ? { dueDate } : {}),
    });
    setTitle('');
    setDueDate('');
  }

  return (
    <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-2">
      <input
        autoFocus
        value={title}
        onChange={e => setTitle(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') onCancel();
        }}
        placeholder="Task title…"
        className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
      <input
        type="date"
        value={dueDate}
        onChange={e => setDueDate(e.target.value)}
        className="rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
      />
      <button
        onClick={submit}
        className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground hover:opacity-90"
      >
        Add
      </button>
      <button onClick={onCancel} className="text-xs text-muted-foreground hover:text-foreground">
        Cancel
      </button>
    </div>
  );
}
