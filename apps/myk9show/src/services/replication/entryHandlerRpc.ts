/**
 * The server function that owns a handler change (MYK9-3139). A saved change on this device
 * carries the call, so the server applies its own rules (who may edit, that the handler person
 * exists) when the write arrives.
 */
export const UPDATE_ENTRY_HANDLER_RPC = 'update_entry_handler_for_entry_management';
