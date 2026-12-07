/**
 * MYK9-2693: Show Desk opened from a Finish line that counted classes ("2 classes to post") lists
 * exactly those classes. The Filter menu cannot show that set, so this line says where it came
 * from; the schedule's "Showing N of M classes. Show all classes" already clears it.
 */
export function FinishClassSetNotice({ count }: { count: number }) {
  return (
    <p className="text-sm" data-testid="finish-class-set-notice">
      Showing the {count === 1 ? 'class' : `${count} classes`} from the Finish list.
    </p>
  );
}
