import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/**
 * The show header's all-is-well device line (MYK9-3428, owner 2026-12-23): one quiet word that
 * opens the detail on tap. Anything that is not all-well is said in words on the header instead.
 */
export function SavedOnDeviceButton({ detail }: { detail: string }) {
  return (
    <span role="status" className="inline-flex">
      <Popover>
        <PopoverTrigger
          data-offline-saved
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm text-muted-foreground underline max-sm:px-0 decoration-dotted underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Saved
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 text-sm">
          <p className="font-semibold text-success">Saved on this device</p>
          <p className="mt-1">All changes saved. {detail}</p>
        </PopoverContent>
      </Popover>
    </span>
  );
}
