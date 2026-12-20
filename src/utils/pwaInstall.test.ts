import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectInstallPlatform,
  getInstallInstructionsByPlatform,
  getInstallPlatformLabel,
  getSharedPWAInstallState,
  isStandaloneDisplayMode,
  setSharedDeferredPrompt,
  setSharedIsInstalled,
  triggerSharedPWAInstall,
  type BeforeInstallPromptEvent,
} from './pwaInstall';

test('detectInstallPlatform identifies Windows and macOS desktop browsers', () => {
  const winChrome = detectInstallPlatform(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Win32',
    0
  );
  assert.equal(winChrome.platform, 'desktop');
  assert.equal(winChrome.isDesktop, true);
  assert.equal(winChrome.isTablet, false);
  assert.equal(winChrome.browser, 'chrome-edge');

  const macSafari = detectInstallPlatform(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    'MacIntel',
    0
  );
  assert.equal(macSafari.platform, 'desktop');
  assert.equal(macSafari.isIOS, false);
  assert.equal(macSafari.browser, 'safari');
});

test('detectInstallPlatform differentiates Android phone and Android tablet', () => {
  const phone = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Linux armv8l',
    5
  );
  assert.equal(phone.platform, 'android');
  assert.equal(phone.isAndroid, true);
  assert.equal(phone.isTablet, false);

  const tablet = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 14; SM-X810) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Linux armv8l',
    10
  );
  assert.equal(tablet.platform, 'android');
  assert.equal(tablet.isTablet, true);
});

test('detectInstallPlatform detects iPhone and modern iPadOS desktop UA via maxTouchPoints', () => {
  const iphone = detectInstallPlatform(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    'iPhone',
    5
  );
  assert.equal(iphone.platform, 'ios');
  assert.equal(iphone.isIOS, true);
  assert.equal(iphone.isTablet, false);

  const ipadDesktopUA = detectInstallPlatform(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    'MacIntel',
    5
  );
  assert.equal(ipadDesktopUA.platform, 'ios');
  assert.equal(ipadDesktopUA.isIOS, true);
  assert.equal(ipadDesktopUA.isTablet, true);
});

test('isStandaloneDisplayMode detects installed standalone mode from media query or iOS navigator.standalone', () => {
  assert.equal(isStandaloneDisplayMode(true, false), true);
  assert.equal(isStandaloneDisplayMode(false, true), true);
  assert.equal(isStandaloneDisplayMode(false, false), false);
  assert.equal(isStandaloneDisplayMode(false, undefined), false);
});

test('getInstallInstructionsByPlatform returns structured guides for desktop, android, and ios', () => {
  for (const platform of ['desktop', 'android', 'ios'] as const) {
    const guide = getInstallInstructionsByPlatform(platform);
    assert.equal(guide.platform, platform);
    assert.ok(guide.title.length > 5);
    assert.equal(guide.steps.length, 3);
    assert.ok(getInstallPlatformLabel(platform).length > 3);
  }
});

test('detectInstallPlatform flags older Android tablets and legacy Chrome versions accurately', () => {
  const android8Tablet = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 8.1.0; SM-T380) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/74.0.3729.157 Safari/537.36',
    'Linux armv7l',
    5
  );
  assert.equal(android8Tablet.platform, 'android');
  assert.equal(android8Tablet.isAndroid, true);
  assert.equal(android8Tablet.isTablet, true);
  assert.equal(android8Tablet.isLegacyAndroid, true);
  assert.equal(android8Tablet.androidVersion, 8);
  assert.equal(android8Tablet.chromeVersion, 74);

  const samsungLegacyTablet = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 9; SM-T510) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/11.2 Chrome/75.0.3770.143 Safari/537.36',
    'Linux armv8l',
    5
  );
  assert.equal(samsungLegacyTablet.platform, 'android');
  assert.equal(samsungLegacyTablet.browser, 'samsung');
  assert.equal(samsungLegacyTablet.isTablet, true);
  assert.equal(samsungLegacyTablet.isLegacyAndroid, true);

  const modernAndroidPhone = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Linux armv8l',
    5
  );
  assert.equal(modernAndroidPhone.isLegacyAndroid, false);

  const samsungGuide = getInstallInstructionsByPlatform('android', {
    browser: 'samsung',
    isTablet: true,
    isLegacyAndroid: true,
  });
  assert.match(samsungGuide.title, /Tablet Android/);
  assert.match(samsungGuide.steps[1].title, /Samsung/);
  assert.ok(samsungGuide.legacyAndroidNote);
});

test('shared PWA install store consumes BeforeInstallPromptEvent once on accept or dismiss and updates desktop guide', async () => {
  const desktopGuide = getInstallInstructionsByPlatform('desktop');
  assert.match(desktopGuide.steps[2].detail, /Chrome/);
  assert.match(desktopGuide.steps[2].detail, /Edge/);

  setSharedIsInstalled(false);
  let promptCalls = 0;
  const dismissedEvent = {
    prompt: async () => {
      promptCalls += 1;
    },
    userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
  } as unknown as BeforeInstallPromptEvent;

  setSharedDeferredPrompt(dismissedEvent);
  assert.equal(getSharedPWAInstallState().deferredPrompt, dismissedEvent);
  const dismissedResult = await triggerSharedPWAInstall();
  assert.equal(dismissedResult, false);
  assert.equal(promptCalls, 1);
  // Event must be cleared after dismissal so subsequent clicks fall back cleanly instead of throwing
  assert.equal(getSharedPWAInstallState().deferredPrompt, null);
  assert.equal(getSharedPWAInstallState().isInstalled, false);

  const acceptedEvent = {
    prompt: async () => {
      promptCalls += 1;
    },
    userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
  } as unknown as BeforeInstallPromptEvent;

  setSharedDeferredPrompt(acceptedEvent);
  const acceptedResult = await triggerSharedPWAInstall();
  assert.equal(acceptedResult, true);
  assert.equal(promptCalls, 2);
  assert.equal(getSharedPWAInstallState().deferredPrompt, null);
  assert.equal(getSharedPWAInstallState().isInstalled, true);

  // Reset state for clean isolation
  setSharedIsInstalled(false);
});
