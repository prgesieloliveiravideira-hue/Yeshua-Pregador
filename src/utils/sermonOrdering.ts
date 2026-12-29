import type { Sermon } from '../types';

export const SERMON_ORDER_STORAGE_KEY = 'yeshua_sermon_order_v1';

export type DropPosition = 'before' | 'after';

export interface RowMenuPlacement {
  placement: 'up' | 'down';
  maxHeightPx: number;
}

/**
 * Computes whether a row action menu should open downward or flip upward
 * so it never clips behind the fixed bottom navigation bar or sticky top header.
 */
export function computeRowMenuPlacement(params: {
  buttonTop: number;
  buttonBottom: number;
  viewportHeight: number;
  topReservedPx?: number;
  bottomReservedPx?: number;
  preferredHeightPx?: number;
}): RowMenuPlacement {
  const topReserved = params.topReservedPx ?? 72;
  const bottomReserved = params.bottomReservedPx ?? 88;
  const preferredHeight = params.preferredHeightPx ?? 360;
  const gap = 8;

  const spaceBelow = Math.max(
    0,
    params.viewportHeight - bottomReserved - params.buttonBottom - gap
  );
  const spaceAbove = Math.max(0, params.buttonTop - topReserved - gap);

  const shouldFlipUp = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
  const available = shouldFlipUp ? spaceAbove : spaceBelow;

  return {
    placement: shouldFlipUp ? 'up' : 'down',
    maxHeightPx: Math.max(160, Math.floor(Math.min(preferredHeight, available))),
  };
}

/**
 * Returns sermons ordered according to saved custom ID order while preserving
 * relative order for any sermons not yet recorded in orderedIds.
 */
export function sortSermonsByOrder<T extends Pick<Sermon, 'id'>>(
  sermons: readonly T[],
  orderedIds: readonly string[]
): T[] {
  if (!orderedIds.length) return [...sermons];

  const rankMap = new Map<string, number>();
  for (let i = 0; i < orderedIds.length; i++) {
    const id = orderedIds[i];
    if (!rankMap.has(id)) {
      rankMap.set(id, i);
    }
  }

  return sermons
    .map((sermon, originalIndex) => ({
      sermon,
      rank: rankMap.has(sermon.id) ? rankMap.get(sermon.id)! : Number.MAX_SAFE_INTEGER,
      originalIndex,
    }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.originalIndex - b.originalIndex;
    })
    .map((entry) => entry.sermon);
}

/**
 * Moves draggedId before or after targetId inside the full custom order array.
 * Ensures every existing sermon ID is included once in the resulting order.
 */
export function reorderSermonIds<T extends Pick<Sermon, 'id'>>(
  currentSermons: readonly T[],
  savedOrder: readonly string[],
  draggedId: string,
  targetId: string,
  position: DropPosition
): string[] {
  const ordered = sortSermonsByOrder(currentSermons, savedOrder).map((s) => s.id);
  if (!draggedId || !targetId || draggedId === targetId) return ordered;

  const fromIndex = ordered.indexOf(draggedId);
  const targetIndex = ordered.indexOf(targetId);
  if (fromIndex === -1 || targetIndex === -1) return ordered;

  const next = [...ordered];
  next.splice(fromIndex, 1);

  const newTargetIndex = next.indexOf(targetId);
  const insertIndex = position === 'before' ? newTargetIndex : newTargetIndex + 1;
  next.splice(insertIndex, 0, draggedId);

  return next;
}

export function loadSavedSermonOrder(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SERMON_ORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

export function saveSermonOrder(ids: readonly string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SERMON_ORDER_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}
