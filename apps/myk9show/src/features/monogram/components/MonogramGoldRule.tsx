/** The hairline-diamond-hairline ornament under Monogram headings. */
export function MonogramGoldRule({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`mg-goldrule ${className ?? ''}`.trim()}>
      <i />◆<i />
    </div>
  );
}
