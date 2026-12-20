import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areNavLocationsEqual,
  recordNavTransition,
  resolveBackNavigation,
  ROOT_HOME_LOCATION,
  type AppNavLocation,
} from './appNavigation';

const makeLoc = (overrides: Partial<AppNavLocation> = {}): AppNavLocation => ({
  ...ROOT_HOME_LOCATION,
  ...overrides,
});

test('recordNavTransition tracks nested screen stack and resets when returning to Home', () => {
  const home = ROOT_HOME_LOCATION;
  const folders = makeLoc({ activeTab: 'sermons', messagesView: 'folders' });
  const folder = makeLoc({ activeTab: 'sermons', messagesView: 'folder', selectedFolder: 'Pregação' });
  const editor = makeLoc({ activeTab: 'sermons', messagesView: 'editor', selectedFolder: 'Pregação' });
  const pulpit = makeLoc({ isPulpitActive: true, activeTab: 'pulpit', messagesView: 'editor' });

  let stack: AppNavLocation[] = [];
  stack = recordNavTransition(stack, home, folders);
  stack = recordNavTransition(stack, folders, folder);
  stack = recordNavTransition(stack, folder, editor);
  stack = recordNavTransition(stack, editor, pulpit);

  assert.equal(stack.length, 4);
  assert.equal(areNavLocationsEqual(stack[0], home), true);
  assert.equal(areNavLocationsEqual(stack[3], editor), true);

  // Clicking bottom Home icon clears history stack
  const cleared = recordNavTransition(stack, pulpit, home);
  assert.deepEqual(cleared, []);
});

test('resolveBackNavigation walks step-by-step from modal -> pulpit -> editor -> folder -> folders -> home -> prompt-exit', () => {
  const home = ROOT_HOME_LOCATION;
  const folders = makeLoc({ activeTab: 'sermons', messagesView: 'folders' });
  const folder = makeLoc({ activeTab: 'sermons', messagesView: 'folder', selectedFolder: 'Pregação' });
  const editor = makeLoc({ activeTab: 'sermons', messagesView: 'editor', selectedFolder: 'Pregação' });
  const pulpit = makeLoc({ isPulpitActive: true, activeTab: 'pulpit', messagesView: 'editor' });

  let stack: AppNavLocation[] = [home, folders, folder, editor];

  // Step 1: Child sub-modal wins over everything
  const subModalStep = resolveBackNavigation({
    currentLocation: pulpit,
    stack,
    overlays: { hasRegisteredSubModal: true, isProjectionOpen: true },
    hasActiveSermon: true,
  });
  assert.deepEqual(subModalStep, { type: 'close-sub-modal' });

  // Step 2: Projection modal closes before exiting pulpit
  const projStep = resolveBackNavigation({
    currentLocation: pulpit,
    stack,
    overlays: { isProjectionOpen: true },
    hasActiveSermon: true,
  });
  assert.deepEqual(projStep, { type: 'close-overlay', overlay: 'isProjectionOpen' });

  // Step 3: Pulpit returns to Editor
  const exitPulpit = resolveBackNavigation({
    currentLocation: pulpit,
    stack,
    overlays: {},
    hasActiveSermon: true,
  });
  assert.equal(exitPulpit.type, 'navigate');
  if (exitPulpit.type === 'navigate') {
    assert.equal(exitPulpit.target.isPulpitActive, false);
    assert.equal(exitPulpit.target.activeTab, 'sermons');
    assert.equal(exitPulpit.target.messagesView, 'editor');
    stack = exitPulpit.nextStack;
  }

  // Step 4: Editor returns to Folder
  const exitEditor = resolveBackNavigation({
    currentLocation: editor,
    stack,
    overlays: {},
    hasActiveSermon: true,
  });
  assert.equal(exitEditor.type, 'navigate');
  if (exitEditor.type === 'navigate') {
    assert.equal(exitEditor.target.messagesView, 'folder');
    stack = exitEditor.nextStack;
  }

  // Step 5: Folder returns to Folders list
  const exitFolder = resolveBackNavigation({
    currentLocation: folder,
    stack,
    overlays: {},
    hasActiveSermon: true,
  });
  assert.equal(exitFolder.type, 'navigate');
  if (exitFolder.type === 'navigate') {
    assert.equal(exitFolder.target.messagesView, 'folders');
    stack = exitFolder.nextStack;
  }

  // Step 6: Folders returns to Home
  const exitFolders = resolveBackNavigation({
    currentLocation: folders,
    stack,
    overlays: {},
    hasActiveSermon: true,
  });
  assert.equal(exitFolders.type, 'navigate');
  if (exitFolders.type === 'navigate') {
    assert.equal(exitFolders.target.activeTab, 'home');
    stack = exitFolders.nextStack;
  }

  // Step 7: Root Home triggers confirmation prompt instead of immediate exit
  const atHome = resolveBackNavigation({
    currentLocation: home,
    stack,
    overlays: {},
    hasActiveSermon: true,
  });
  assert.deepEqual(atHome, { type: 'prompt-exit' });

  // Step 8: Back while exit confirmation dialog is open dismisses dialog safely
  const cancelExit = resolveBackNavigation({
    currentLocation: home,
    stack: [],
    overlays: { isExitConfirmOpen: true },
    hasActiveSermon: true,
  });
  assert.deepEqual(cancelExit, { type: 'close-exit-confirm' });
});

test('resolveBackNavigation handles receiver mode and empty-stack parent fallbacks cleanly', () => {
  const receiverRes = resolveBackNavigation({
    currentLocation: makeLoc({ isReceiverMode: true }),
    stack: [],
    overlays: {},
    hasActiveSermon: false,
  });
  assert.equal(receiverRes.type, 'navigate');
  if (receiverRes.type === 'navigate') {
    assert.equal(receiverRes.target.isReceiverMode, false);
    assert.equal(receiverRes.target.activeTab, 'home');
  }

  const deepEditorFallback = resolveBackNavigation({
    currentLocation: makeLoc({ activeTab: 'sermons', messagesView: 'editor', selectedFolder: 'Jovens' }),
    stack: [],
    overlays: {},
    hasActiveSermon: true,
  });
  assert.equal(deepEditorFallback.type, 'navigate');
  if (deepEditorFallback.type === 'navigate') {
    assert.equal(deepEditorFallback.target.messagesView, 'folder');
    assert.equal(deepEditorFallback.target.selectedFolder, 'Jovens');
  }
});
