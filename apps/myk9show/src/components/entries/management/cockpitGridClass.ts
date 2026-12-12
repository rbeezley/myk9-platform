/**
 * The cockpit's list/detail grid. On a phone (compact) it is one column that may shrink
 * to the viewport: `grid-cols-1` is `minmax(0,1fr)`. Without it the implicit track is
 * `auto`, which grows to the open form's min-content (wide payment menus, dog action
 * buttons) and pushes the page 628px wide at 375px (MYK9-2962).
 */
export function cockpitGridClass(compact: boolean): string {
  return compact
    ? 'grid grid-cols-1 items-start gap-4'
    : 'grid grid-cols-[minmax(30rem,1.1fr)_minmax(25rem,.9fr)] items-start gap-4';
}
