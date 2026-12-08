import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listSupportTicketMessages,
  listSupportTickets,
  markSupportTicketMessagesRead,
  postSupportTicketMessage,
  updateSupportTicketQuestionTag,
  updateSupportTicketStatus,
  type ListSupportTicketsOptions,
  type SupportTicketStatus,
} from './supportTickets';

export const supportTicketKeys = {
  all: ['support-tickets'] as const,
  lists: () => [...supportTicketKeys.all, 'list'] as const,
  list: (status?: SupportTicketStatus, options?: ListSupportTicketsOptions) =>
    [
      ...supportTicketKeys.lists(),
      status ?? 'all',
      options?.resolveOwners ? 'with-owners' : 'default',
    ] as const,
  messages: (ticketId: string) => [...supportTicketKeys.all, 'messages', ticketId] as const,
};

export function useSupportTickets(
  status?: SupportTicketStatus,
  options?: ListSupportTicketsOptions & {
    /** Keep the read current on a page that stays open; not part of the query key. */
    refetchIntervalMs?: number;
  }
) {
  return useQuery({
    queryKey: supportTicketKeys.list(status, options),
    queryFn: () => listSupportTickets(status, options),
    ...(options?.refetchIntervalMs ? { refetchInterval: options.refetchIntervalMs } : {}),
  });
}

export function useSupportTicketMessages(ticketId: string | null) {
  return useQuery({
    queryKey: supportTicketKeys.messages(ticketId ?? 'none'),
    queryFn: () => listSupportTicketMessages(ticketId!),
    enabled: !!ticketId,
  });
}

export function usePostSupportTicketMessage(ticketId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postSupportTicketMessage,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: supportTicketKeys.messages(ticketId) }),
        queryClient.invalidateQueries({ queryKey: supportTicketKeys.lists() }),
      ]);
    },
  });
}

export function useMarkSupportTicketMessagesRead(ticketId: string, readerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markSupportTicketMessagesRead(ticketId, readerId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: supportTicketKeys.messages(ticketId) });
    },
  });
}

export function useUpdateSupportTicketStatus(ticketId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (status: SupportTicketStatus) => updateSupportTicketStatus(ticketId, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: supportTicketKeys.all });
    },
  });
}

export function useUpdateSupportTicketQuestionTag(ticketId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (questionTag: string | null) =>
      updateSupportTicketQuestionTag(ticketId, questionTag),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: supportTicketKeys.all });
    },
  });
}
