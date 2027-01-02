/** One element or level picked on the charts; the results list shows only its runs. */
export interface ResultFilter {
  kind: 'element' | 'level';
  value: string;
}
