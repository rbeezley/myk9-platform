/** MYK9-2479: how a saved desk payment is named in the upload queue. No imports: a leaf module. */
export const DESK_PAYMENT_TABLE = 'show_payments';
export const DESK_PAYMENT_RPC = 'record_enrollment_payment';

export function isDeskPaymentMutation(mutation: {
  tableName: string;
  rpc?: { name: string } | undefined;
}): boolean {
  return mutation.tableName === DESK_PAYMENT_TABLE && mutation.rpc?.name === DESK_PAYMENT_RPC;
}
