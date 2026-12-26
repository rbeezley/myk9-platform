/**
 * MYK9-2415: the tasks in the Actions and search palette (Ctrl K) that the rendered-text walk opens.
 * Each names text its destination shows and the palette and the show page behind it do not, so a
 * click that opens nothing, or the wrong thing, fails the walk instead of recording unrelated text.
 */
export interface PaletteTask {
  /** The task as the palette lists it. */
  task: string;
  /** Text that must be among the recorded lines once the task is open. */
  expects: RegExp;
}

export const PALETTE_TASKS: readonly PaletteTask[] = [
  { task: 'Edit show details', expects: /^Editing details for /i },
  {
    task: 'Add entry',
    expects: /^Find the dog or its owner, or add them, then choose classes and payment\.$/i,
  },
  { task: 'Add trial', expects: /Add another trial to continue setting up this show/i },
  { task: 'Add classes', expects: /total classes configured across/i },
  { task: 'Select classes', expects: /^Select every class in Trial/i },
  // The desk's own search box, drawn only once its exhibitor list is ready (MYK9-3588).
  { task: 'Check-in desk', expects: /^Search name, dog, armband$/i },
  { task: 'Self check-in', expects: /Control exhibitor self check-in by show, trial, or class/i },
  { task: 'Access codes', expects: /^Copy Admin code$/i },
  {
    task: 'Send a message',
    // The row opens the Message Center composer on this show (MYK9-3054).
    expects: /^Send a show message to everyone, a class, or checked-in exhibitors\.$/i,
  },
  { task: 'Email delivery status', expects: /^Delivery history$/i },
  { task: 'Lunch orders', expects: /^Lunch order for /i },
  { task: 'Judge supplies', expects: /Set what each judge is handed/i },
  { task: 'Tasks and notes', expects: /Keep show-specific reminders together/i },
  { task: 'Incident log', expects: /Record incidents while details are fresh/i },
  {
    task: 'Add show',
    // The wizard's step region is labelled with its rail title; Show Details became Basics (MYK9-3047).
    expects: /^Step 1: Basics$/i,
  },
  { task: 'Add dog', expects: /^No registration number yet$/i },
  { task: 'Add person', expects: /^Add a person profile$/i },
  { task: 'Add club', expects: /^Brand color$/i },
];

/**
 * True when one of the recorded lines matches what the task's destination must show, and none of
 * the lines the page showed before the task was opened does. A text the page already carries
 * proves nothing about a destination, so it can never pass this check.
 */
export function opensExpectedPanel(
  lines: readonly string[],
  expects: RegExp,
  before: readonly string[] = []
): boolean {
  const matches = (all: readonly string[]) => all.some(line => expects.test(line.trim()));
  return matches(lines) && !matches(before);
}
