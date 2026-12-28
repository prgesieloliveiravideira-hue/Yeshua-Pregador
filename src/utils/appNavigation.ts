import type { ActiveTab } from '../components/Header';
import type { MessagesScreenView } from '../components/MessageEditor';

export interface AppNavLocation {
  isReceiverMode: boolean;
  isPulpitActive: boolean;
  activeTab: ActiveTab;
  messagesView: MessagesScreenView;
  selectedFolder: string;
  selectedPreachingTheme: string | null;
}

export interface OpenOverlaysSnapshot {
  isExitConfirmOpen?: boolean;
  isPendingDriveConfirmOpen?: boolean;
  isPendingDuplicateOpen?: boolean;
  isSlideStyleModalOpen?: boolean;
  isBibleDrawerOpen?: boolean;
  isAiWizardOpen?: boolean;
  isImportOpen?: boolean;
  isFlourishOpen?: boolean;
  isLaunchModalOpen?: boolean;
  isProjectionOpen?: boolean;
  hasRegisteredSubModal?: boolean;
}

export type BackResolutionAction =
  | { type: 'close-exit-confirm' }
  | { type: 'close-sub-modal' }
  | { type: 'close-overlay'; overlay: keyof OpenOverlaysSnapshot }
  | { type: 'navigate'; target: AppNavLocation; nextStack: AppNavLocation[] }
  | { type: 'prompt-exit' };

export const ROOT_HOME_LOCATION: AppNavLocation = {
  isReceiverMode: false,
  isPulpitActive: false,
  activeTab: 'home',
  messagesView: 'folders',
  selectedFolder: 'Pregação',
  selectedPreachingTheme: null,
};

export function normalizeNavLocation(loc: AppNavLocation): AppNavLocation {
  if (loc.isReceiverMode) {
    return {
      isReceiverMode: true,
      isPulpitActive: false,
      activeTab: 'home',
      messagesView: 'folders',
      selectedFolder: loc.selectedFolder || 'Pregação',
      selectedPreachingTheme: null,
    };
  }
  if (loc.isPulpitActive) {
    return {
      isReceiverMode: false,
      isPulpitActive: true,
      activeTab: 'pulpit',
      messagesView: loc.messagesView || 'editor',
      selectedFolder: loc.selectedFolder || 'Pregação',
      selectedPreachingTheme: loc.selectedPreachingTheme ?? null,
    };
  }
  return {
    isReceiverMode: false,
    isPulpitActive: false,
    activeTab: loc.activeTab || 'home',
    messagesView: loc.activeTab === 'sermons' ? loc.messagesView : 'folders',
    selectedFolder: loc.selectedFolder || 'Pregação',
    selectedPreachingTheme:
      loc.activeTab === 'sermons' ? (loc.selectedPreachingTheme ?? null) : null,
  };
}

export function isRootHomeLocation(loc: AppNavLocation): boolean {
  return !loc.isReceiverMode && !loc.isPulpitActive && loc.activeTab === 'home';
}

export function areNavLocationsEqual(a: AppNavLocation, b: AppNavLocation): boolean {
  const na = normalizeNavLocation(a);
  const nb = normalizeNavLocation(b);
  return (
    na.isReceiverMode === nb.isReceiverMode &&
    na.isPulpitActive === nb.isPulpitActive &&
    na.activeTab === nb.activeTab &&
    na.messagesView === nb.messagesView &&
    na.selectedFolder === nb.selectedFolder &&
    na.selectedPreachingTheme === nb.selectedPreachingTheme
  );
}

/**
 * Updates the in-app navigation stack when moving from `previous` to `next`.
 * Returning to the root Home screen resets history so Back from Home asks to exit
 * instead of bouncing backwards into old tabs.
 */
export function recordNavTransition(
  stack: AppNavLocation[],
  previous: AppNavLocation,
  next: AppNavLocation,
  maxDepth = 20
): AppNavLocation[] {
  const normPrev = normalizeNavLocation(previous);
  const normNext = normalizeNavLocation(next);

  if (areNavLocationsEqual(normPrev, normNext)) {
    return stack;
  }

  if (isRootHomeLocation(normNext)) {
    return [];
  }

  const top = stack[stack.length - 1];
  const nextStack = top && areNavLocationsEqual(top, normPrev) ? [...stack] : [...stack, normPrev];

  if (nextStack.length > maxDepth) {
    return nextStack.slice(nextStack.length - maxDepth);
  }
  return nextStack;
}

/**
 * Resolves what happens when the user presses the tablet/phone hardware Back button.
 */
export function resolveBackNavigation(params: {
  currentLocation: AppNavLocation;
  stack: AppNavLocation[];
  overlays: OpenOverlaysSnapshot;
  hasActiveSermon: boolean;
}): BackResolutionAction {
  const { overlays, hasActiveSermon } = params;
  const current = normalizeNavLocation(params.currentLocation);

  // 1. Registered nested child overlays / modals / drawers (highest priority)
  if (overlays.hasRegisteredSubModal) {
    return { type: 'close-sub-modal' };
  }

  // 2. Exit confirmation dialog itself -> dismiss and stay safely in app
  if (overlays.isExitConfirmOpen) {
    return { type: 'close-exit-confirm' };
  }

  // 3. Global top-level modals in top-most visual z-index order
  const overlayPriority: Array<keyof OpenOverlaysSnapshot> = [
    'isPendingDriveConfirmOpen',
    'isPendingDuplicateOpen',
    'isSlideStyleModalOpen',
    'isBibleDrawerOpen',
    'isAiWizardOpen',
    'isImportOpen',
    'isFlourishOpen',
    'isLaunchModalOpen',
    'isProjectionOpen',
  ];

  for (const key of overlayPriority) {
    if (overlays[key]) {
      return { type: 'close-overlay', overlay: key };
    }
  }

  // 4. Receiver mode always steps back to Home
  if (current.isReceiverMode) {
    return {
      type: 'navigate',
      target: ROOT_HOME_LOCATION,
      nextStack: [],
    };
  }

  // 5. Pop previous valid screen from stack
  const remaining = [...params.stack];
  while (remaining.length > 0) {
    const candidate = normalizeNavLocation(remaining.pop()!);
    if (areNavLocationsEqual(candidate, current)) continue;
    if (candidate.activeTab === 'sermons' && candidate.messagesView === 'editor' && !hasActiveSermon) {
      continue;
    }
    return {
      type: 'navigate',
      target: candidate,
      nextStack: isRootHomeLocation(candidate) ? [] : remaining,
    };
  }

  // 6. Logical parent fallbacks when stack is empty (e.g. opened directly into a subview)
  if (current.isPulpitActive) {
    if (hasActiveSermon) {
      return {
        type: 'navigate',
        target: {
          isReceiverMode: false,
          isPulpitActive: false,
          activeTab: 'sermons',
          messagesView: 'editor',
          selectedFolder: current.selectedFolder,
          selectedPreachingTheme: current.selectedPreachingTheme,
        },
        nextStack: [],
      };
    }
    return { type: 'navigate', target: ROOT_HOME_LOCATION, nextStack: [] };
  }

  if (current.activeTab === 'sermons') {
    if (current.messagesView === 'editor') {
      return {
        type: 'navigate',
        target: {
          isReceiverMode: false,
          isPulpitActive: false,
          activeTab: 'sermons',
          messagesView: 'folder',
          selectedFolder: current.selectedFolder,
          selectedPreachingTheme: current.selectedPreachingTheme,
        },
        nextStack: [],
      };
    }
    if (current.messagesView === 'folder' || current.messagesView === 'favorites') {
      return {
        type: 'navigate',
        target: {
          isReceiverMode: false,
          isPulpitActive: false,
          activeTab: 'sermons',
          messagesView: 'folders',
          selectedFolder: current.selectedFolder,
          selectedPreachingTheme: null,
        },
        nextStack: [],
      };
    }
    return { type: 'navigate', target: ROOT_HOME_LOCATION, nextStack: [] };
  }

  if (!isRootHomeLocation(current)) {
    return { type: 'navigate', target: ROOT_HOME_LOCATION, nextStack: [] };
  }

  // 7. Already at root Home with nothing open -> ask before closing app
  return { type: 'prompt-exit' };
}

export const PULPIT_SESSION_STORAGE_KEY = 'yeshua_active_pulpit_session_v1';
export const RECEIVER_SESSION_STORAGE_KEY = 'yeshua_active_receiver_session_v1';

export interface ActivePulpitSessionSnapshot {
  isPulpitActive: boolean;
  sermonId: string;
  currentTopicIndex: number;
  updatedAt: number;
}

export interface ActiveReceiverSessionSnapshot {
  isReceiverMode: boolean;
  code: string;
  updatedAt: number;
}

export type ReceiverBackAction =
  | { type: 'prompt-confirm' }
  | { type: 'exit-now' };

export function resolveReceiverBackAction(params: {
  isActiveProjectionOrFixed: boolean;
  isExitConfirmAlreadyOpen: boolean;
}): ReceiverBackAction {
  if (params.isExitConfirmAlreadyOpen) {
    return { type: 'exit-now' };
  }
  if (params.isActiveProjectionOrFixed) {
    return { type: 'prompt-confirm' };
  }
  return { type: 'exit-now' };
}

export function saveActivePulpitSession(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined,
  session: ActivePulpitSessionSnapshot | null
): void {
  if (!storage) return;
  try {
    if (!session || !session.isPulpitActive || !session.sermonId) {
      storage.removeItem(PULPIT_SESSION_STORAGE_KEY);
      return;
    }
    storage.setItem(
      PULPIT_SESSION_STORAGE_KEY,
      JSON.stringify({
        isPulpitActive: true,
        sermonId: session.sermonId,
        currentTopicIndex: Math.max(0, Math.floor(session.currentTopicIndex || 0)),
        updatedAt: session.updatedAt || Date.now(),
      })
    );
  } catch {}
}

export function readActivePulpitSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  maxAgeMs = 12 * 60 * 60 * 1000,
  nowMs = Date.now()
): ActivePulpitSessionSnapshot | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PULPIT_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActivePulpitSessionSnapshot>;
    if (
      !parsed ||
      parsed.isPulpitActive !== true ||
      typeof parsed.sermonId !== 'string' ||
      !parsed.sermonId.trim()
    ) {
      return null;
    }
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
    if (updatedAt > 0 && nowMs - updatedAt > maxAgeMs) {
      return null;
    }
    return {
      isPulpitActive: true,
      sermonId: parsed.sermonId,
      currentTopicIndex:
        typeof parsed.currentTopicIndex === 'number' && parsed.currentTopicIndex >= 0
          ? Math.floor(parsed.currentTopicIndex)
          : 0,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveActiveReceiverSession(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined,
  session: ActiveReceiverSessionSnapshot | null
): void {
  if (!storage) return;
  try {
    if (!session || !session.isReceiverMode) {
      storage.removeItem(RECEIVER_SESSION_STORAGE_KEY);
      return;
    }
    storage.setItem(
      RECEIVER_SESSION_STORAGE_KEY,
      JSON.stringify({
        isReceiverMode: true,
        code: String(session.code || '').trim(),
        updatedAt: session.updatedAt || Date.now(),
      })
    );
  } catch {}
}

export function readActiveReceiverSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  maxAgeMs = 12 * 60 * 60 * 1000,
  nowMs = Date.now()
): ActiveReceiverSessionSnapshot | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RECEIVER_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveReceiverSessionSnapshot>;
    if (!parsed || parsed.isReceiverMode !== true) {
      return null;
    }
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
    if (updatedAt > 0 && nowMs - updatedAt > maxAgeMs) {
      return null;
    }
    return {
      isReceiverMode: true,
      code: typeof parsed.code === 'string' ? parsed.code.trim() : '',
      updatedAt,
    };
  } catch {
    return null;
  }
}

