import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTimerPhase,
  formatTime,
  computeTimerStatus,
  calculateTopicTargetSeconds,
} from './timerLogic';

test('calculateTimerPhase correctly identifies color phases', () => {
  const total = 1000; // 1000 seconds
  
  // 0% to 49% -> normal (green)
  assert.equal(calculateTimerPhase(0, total), 'normal');
  assert.equal(calculateTimerPhase(200, total), 'normal');
  assert.equal(calculateTimerPhase(499, total), 'normal');

  // 50% to 79% -> halfway (yellow / atenção)
  assert.equal(calculateTimerPhase(500, total), 'halfway');
  assert.equal(calculateTimerPhase(799, total), 'halfway');

  // 80% to 100% -> warning (red / aviso de conclusão)
  assert.equal(calculateTimerPhase(800, total), 'warning');
  assert.equal(calculateTimerPhase(999, total), 'warning');
  assert.equal(calculateTimerPhase(1000, total), 'warning');

  // >100% -> exceeded (tempo estourado com moldura piscante)
  assert.equal(calculateTimerPhase(1001, total), 'exceeded');
  assert.equal(calculateTimerPhase(1200, total), 'exceeded');
});

test('formatTime pads minutes and seconds properly', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65), '01:05');
  assert.equal(formatTime(3600), '60:00');
  assert.equal(formatTime(1500), '25:00');
});

test('computeTimerStatus returns proper remaining and exceeded strings', () => {
  const total = 600; // 10 minutes

  // Running with remaining time
  const status1 = computeTimerStatus(120, total);
  assert.equal(status1.phase, 'normal');
  assert.equal(status1.isExceeded, false);
  assert.equal(status1.remainingSeconds, 480);
  assert.equal(status1.displayFormatted, '08:00');

  // Halfway check
  const status2 = computeTimerStatus(350, total);
  assert.equal(status2.phase, 'halfway');
  assert.equal(status2.displayFormatted, '04:10');

  // Exceeded time check
  const status3 = computeTimerStatus(645, total);
  assert.equal(status3.phase, 'exceeded');
  assert.equal(status3.isExceeded, true);
  assert.equal(status3.extraSeconds, 45);
  assert.equal(status3.displayFormatted, '+00:45');
});

test('calculateTopicTargetSeconds divides time evenly', () => {
  assert.equal(calculateTopicTargetSeconds(1800, 4), 450); // 30 min / 4 topics = 7.5 min = 450s
  assert.equal(calculateTopicTargetSeconds(1800, 0), 0);
});
