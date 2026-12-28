/** What a signed-in account sees after its passcode checks out: join, or sign out first. */
import { JoinShowConfirmation } from './JoinShowConfirmation';
import { SignOutForCodeDialog, type SignOutForCodeDialogProps } from './SignOutForCodeDialog';

interface PasscodeJoinDialogProps extends SignOutForCodeDialogProps {
  needsSignOut: boolean;
  isJoining: boolean;
  onConfirm: () => void;
}

export function PasscodeJoinDialog({
  needsSignOut,
  isJoining,
  onConfirm,
  ...props
}: PasscodeJoinDialogProps) {
  if (needsSignOut) return <SignOutForCodeDialog {...props} />;
  return (
    <JoinShowConfirmation
      open
      userName={props.userName}
      showName={props.showName}
      role={props.role}
      isJoining={isJoining}
      onConfirm={onConfirm}
      onCancel={props.onCancel}
    />
  );
}
