import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PULPIT_PREFS,
  isOutlineOnlyMode,
  loadPulpitPrefs,
  serializePulpitPrefs,
  setOutlineOnlyMode,
  updatePulpitPref,
} from './pulpitPreferences';

describe('pulpitPreferences', () => {
  it('defaults all optional presentation elements to ON', () => {
    assert.deepEqual(loadPulpitPrefs(null), DEFAULT_PULPIT_PREFS);
    assert.deepEqual(loadPulpitPrefs(undefined), DEFAULT_PULPIT_PREFS);
    assert.deepEqual(loadPulpitPrefs(''), DEFAULT_PULPIT_PREFS);
    assert.deepEqual(loadPulpitPrefs('{not-json'), DEFAULT_PULPIT_PREFS);
    assert.equal(isOutlineOnlyMode(DEFAULT_PULPIT_PREFS), false);
  });

  it('parses partial valid JSON and fills missing fields with defaults', () => {
    const loaded = loadPulpitPrefs(JSON.stringify({ showSlidePanel: false }));
    assert.deepEqual(loaded, {
      showClockAndTimer: true,
      showSlidePanel: false,
      showBibleControls: true,
    });
  });

  it('ignores non-boolean garbage values safely', () => {
    const loaded = loadPulpitPrefs(
      JSON.stringify({
        showClockAndTimer: 'off',
        showSlidePanel: 0,
        showBibleControls: false,
      })
    );
    assert.deepEqual(loaded, {
      showClockAndTimer: true,
      showSlidePanel: true,
      showBibleControls: false,
    });
  });

  it('serializes and round-trips preferences cleanly', () => {
    const custom = {
      showClockAndTimer: false,
      showSlidePanel: true,
      showBibleControls: false,
    };
    const roundTripped = loadPulpitPrefs(serializePulpitPrefs(custom));
    assert.deepEqual(roundTripped, custom);
  });

  it('toggles individual presentation options immutably', () => {
    const next = updatePulpitPref(DEFAULT_PULPIT_PREFS, 'showClockAndTimer', false);
    assert.equal(next.showClockAndTimer, false);
    assert.equal(next.showSlidePanel, true);
    assert.equal(next.showBibleControls, true);
    assert.equal(DEFAULT_PULPIT_PREFS.showClockAndTimer, true);
  });

  it('detects and applies outline-only mode (all optional controls OFF)', () => {
    const outlineOnly = setOutlineOnlyMode(true);
    assert.deepEqual(outlineOnly, {
      showClockAndTimer: false,
      showSlidePanel: false,
      showBibleControls: false,
    });
    assert.equal(isOutlineOnlyMode(outlineOnly), true);

    const restored = setOutlineOnlyMode(false);
    assert.deepEqual(restored, DEFAULT_PULPIT_PREFS);
    assert.equal(isOutlineOnlyMode(restored), false);
  });
});
