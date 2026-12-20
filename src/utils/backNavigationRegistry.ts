import { useEffect, useRef } from 'react';

type BackHandlerFn = () => void;

interface BackHandlerEntry {
  id: number;
  handler: BackHandlerFn;
}

const backHandlerStack: BackHandlerEntry[] = [];
let nextBackHandlerId = 1;

export function pushBackHandler(handler: BackHandlerFn): () => void {
  const id = nextBackHandlerId++;
  backHandlerStack.push({ id, handler });
  return () => {
    const idx = backHandlerStack.findIndex((entry) => entry.id === id);
    if (idx !== -1) {
      backHandlerStack.splice(idx, 1);
    }
  };
}

export function hasRegisteredBackHandler(): boolean {
  return backHandlerStack.length > 0;
}

export function invokeTopBackHandler(): boolean {
  const top = backHandlerStack[backHandlerStack.length - 1];
  if (!top) return false;
  top.handler();
  return true;
}

/**
 * Registers a LIFO back-button interceptor while `isActive` is true.
 * Used by child drawers, pickers, and multi-step modals so the Android/tablet
 * Back button closes them step-by-step instead of exiting the app.
 */
export function useBackButtonHandler(isActive: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isActive) return undefined;
    return pushBackHandler(() => {
      onBackRef.current();
    });
  }, [isActive]);
}
