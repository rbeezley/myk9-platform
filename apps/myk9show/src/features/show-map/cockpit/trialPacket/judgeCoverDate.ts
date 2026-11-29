// The cover date formatter, on its own so the trial packet panel can use it without loading jsPDF
// (judgeCoverSheet.ts imports jsPDF at the top). MYK9-2582.
export { formatCoverDate } from '../../../../../../../supabase/functions/_shared/trialPacket/renderer/judgeCoverSheet.ts';
