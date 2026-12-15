import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../utils/pwaInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      data-testid="offline-indicator"
      className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-stone-950 shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modo offline — suas mensagens locais continuam disponíveis</span>
    </div>
  );
};
