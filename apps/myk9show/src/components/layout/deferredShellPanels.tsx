/** The shell's on-demand overlays (MYK9-3359); see components/common/deferredPanel.tsx. */
import type { ComponentProps } from 'react';
import { deferredPanel } from '@/components/common/deferredPanel';
import type { CommandPalette } from '@/components/common/CommandPalette';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { useNotificationStore } from '@/store/notificationStore';

const Palette = deferredPanel<ComponentProps<typeof CommandPalette>>('Actions', () =>
  import('@/components/common/CommandPalette').then(m => m.CommandPalette)
);
const AskQ = deferredPanel<object>('Ask Q', () =>
  import('@/components/askq/AskQPanel').then(m => m.AskQPanel)
);
const Messages = deferredPanel<object>('Message Center', () =>
  import('@/components/notifications/MessageCenterPanel').then(m => m.MessageCenterPanel)
);

export function DeferredCommandPalette(props: ComponentProps<typeof CommandPalette>) {
  return <Palette {...props} requested={props.open} onDismiss={() => props.onOpenChange(false)} />;
}

export function DeferredAskQPanel() {
  const isOpen = useAskQPanelStore(state => state.isOpen);
  const close = useAskQPanelStore(state => state.close);
  return <AskQ requested={isOpen} onDismiss={close} />;
}

export function DeferredMessageCenter() {
  const isOpen = useNotificationStore(state => state.isCenterOpen);
  const close = useNotificationStore(state => state.closeCenter);
  return <Messages requested={isOpen} onDismiss={close} />;
}
