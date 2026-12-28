/** What a signed-in account sees after its passcode checks out: join, or sign out first. */
import { JoinShowConfirmation } from './JoinShowConfirmation';
import { SignOutForCodeDialog, type SignOutForCodeDialogProps } from './SignOutForCodeDialog';

interface PasscodeJoinDialogProps extends SignOutForCodeDialogProps {
  needsSignOut: boolean;
  isJoining: boolean;
  judgeName?: string | undefined;
  onConfirm: () => void;
}

export function PasscodeJoinDialog({
  needsSignOut,
  isJoining,
  onConfirm,
  judgeName,
  ...props
}: PasscodeJoinDialogProps) {
  if (needsSignOut) return <SignOutForCodeDialog {...props} />;
  return (
    <JoinShowConfirmation
      open
      userName={props.userName}
      showName={props.showName}
      role={props.role}
      judgeName={judgeName}
      isJoining={isJoining}
      onConfirm={onConfirm}
      onCancel={props.onCancel}
    />
  );
}
