import { unsentCopyFileName, type UnsentWorkCopy } from '@/services/replication/unsentWorkCopy';

interface SaveFilePicker {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export type SaveCopyOutcome = 'saved' | 'cancelled';

/**
 * Writes the copy where the secretary chooses: the browser's save dialog when it has one (a
 * folder or USB stick), otherwise an ordinary download. Never throws on a cancelled dialog.
 */
export async function saveCopyFile(copy: UnsentWorkCopy): Promise<SaveCopyOutcome> {
  const text = JSON.stringify(copy);
  const name = unsentCopyFileName(new Date(copy.savedAt));
  const picker = (window as unknown as SaveFilePicker).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const handle = await picker.call(window, {
        suggestedName: name,
        types: [{ description: 'myK9Show unsent work', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      return 'saved';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
