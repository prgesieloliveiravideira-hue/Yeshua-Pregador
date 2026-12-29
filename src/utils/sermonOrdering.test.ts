import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRowMenuPlacement,
  reorderSermonIds,
  sortSermonsByOrder,
} from './sermonOrdering.ts';

test('computeRowMenuPlacement flips upward when near the bottom nav bar', () => {
  const result = computeRowMenuPlacement({
    buttonTop: 640,
    buttonBottom: 672,
    viewportHeight: 800,
    topReservedPx: 72,
    bottomReservedPx: 88,
    preferredHeightPx: 360,
  });

  assert.equal(result.placement, 'up');
  assert.equal(result.maxHeightPx, 360);
});

test('computeRowMenuPlacement opens downward when there is enough space below', () => {
  const result = computeRowMenuPlacement({
    buttonTop: 180,
    buttonBottom: 212,
    viewportHeight: 900,
    topReservedPx: 72,
    bottomReservedPx: 88,
    preferredHeightPx: 360,
  });

  assert.equal(result.placement, 'down');
  assert.equal(result.maxHeightPx, 360);
});

test('computeRowMenuPlacement clamps maxHeight on very short viewports', () => {
  const result = computeRowMenuPlacement({
    buttonTop: 220,
    buttonBottom: 252,
    viewportHeight: 500,
    topReservedPx: 72,
    bottomReservedPx: 88,
    preferredHeightPx: 400,
  });

  assert.ok(result.maxHeightPx >= 160);
  assert.ok(result.maxHeightPx <= 400);
});

test('sortSermonsByOrder applies saved order and keeps unknown sermons at the end in original order', () => {
  const sermons = [
    { id: 'a' },
    { id: 'b' },
    { id: 'c' },
    { id: 'd' },
  ];

  const sorted = sortSermonsByOrder(sermons, ['c', 'a', 'deleted-id']);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['c', 'a', 'b', 'd']
  );
});

test('reorderSermonIds moves item before and after target cleanly', () => {
  const sermons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

  const movedUp = reorderSermonIds(sermons, [], 'd', 'b', 'before');
  assert.deepEqual(movedUp, ['a', 'd', 'b', 'c']);

  const movedDown = reorderSermonIds(sermons, movedUp, 'a', 'c', 'after');
  assert.deepEqual(movedDown, ['d', 'b', 'c', 'a']);
});

test('reorderSermonIds is a no-op when dragged equals target or missing', () => {
  const sermons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  assert.deepEqual(reorderSermonIds(sermons, [], 'b', 'b', 'before'), ['a', 'b', 'c']);
  assert.deepEqual(reorderSermonIds(sermons, [], 'x', 'b', 'before'), ['a', 'b', 'c']);
});
