/**
 * Qualified and NQ are the common results, so they share a wider first row; the
 * rest sit on the second (owner, MYK9-3806). Every scent work sheet uses this.
 */
export const resultRowsClass = 'grid grid-cols-6 gap-2';

export function resultSpanClass(value: string): string {
  return value === 'Q' || value === 'NQ' ? 'col-span-3' : 'col-span-2';
}
