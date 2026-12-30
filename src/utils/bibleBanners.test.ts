import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BIBLE_BANNERS,
  DEFAULT_BIBLE_BANNER_STATE,
  MAX_CUSTOM_BIBLE_BANNERS,
  addCustomBibleBanner,
  applyBibleBannerToVerseSlide,
  getBibleBannerVisualKey,
  loadBibleBannerState,
  removeCustomBibleBanner,
  resolveActiveBibleBanner,
  sanitizeBibleBannerHexColor,
  sanitizeBibleBannerImageUrl,
  selectBibleBanner,
  serializeBibleBannerState,
  setBibleBannerEnabled,
} from './bibleBanners';

describe('bibleBanners', () => {
  it('provides exactly 5 curated default color banners with valid hex and contrast modes', () => {
    assert.equal(DEFAULT_BIBLE_BANNERS.length, 5);
    const ids = new Set(DEFAULT_BIBLE_BANNERS.map((b) => b.id));
    assert.equal(ids.size, 5);

    for (const banner of DEFAULT_BIBLE_BANNERS) {
      assert.equal(banner.kind, 'color');
      assert.equal(banner.isDefault, true);
      assert.ok(sanitizeBibleBannerHexColor(banner.value), `Invalid hex: ${banner.value}`);
      assert.ok(banner.textMode === 'light' || banner.textMode === 'dark');
      assert.ok(banner.label.length > 0);
    }

    // Includes both dark (light ink) and light (dark ink) options
    assert.ok(DEFAULT_BIBLE_BANNERS.some((b) => b.textMode === 'light'));
    assert.ok(DEFAULT_BIBLE_BANNERS.some((b) => b.textMode === 'dark'));
  });

  it('defaults to disabled state with first default color selected', () => {
    assert.equal(DEFAULT_BIBLE_BANNER_STATE.enabled, false);
    assert.equal(DEFAULT_BIBLE_BANNER_STATE.activeBannerId, DEFAULT_BIBLE_BANNERS[0].id);
    assert.equal(resolveActiveBibleBanner(loadBibleBannerState(null)), null);
    assert.equal(resolveActiveBibleBanner(loadBibleBannerState('invalid-json')), null);
  });

  it('enables and switches between default color banners cleanly', () => {
    let state = loadBibleBannerState(null);
    state = selectBibleBanner(state, 'bible-color-parchment');
    assert.equal(state.enabled, true);
    assert.equal(state.activeBannerId, 'bible-color-parchment');

    const active = resolveActiveBibleBanner(state);
    assert.equal(active?.value, '#F6F1E3');
    assert.equal(active?.textMode, 'dark');

    state = setBibleBannerEnabled(state, false);
    assert.equal(resolveActiveBibleBanner(state), null);
    assert.equal(state.activeBannerId, 'bible-color-parchment');

    // Selecting unknown id is a no-op
    const unchanged = selectBibleBanner(state, 'does-not-exist');
    assert.deepEqual(unchanged, state);
  });

  it('adds, persists, deduplicates, caps, and removes custom image banners', () => {
    let state = loadBibleBannerState(null);
    state = addCustomBibleBanner(state, {
      id: 'img-1',
      label: 'Céu Dourado',
      kind: 'image',
      value: 'https://example.com/banner-1.jpg',
      textMode: 'light',
    });

    assert.equal(state.enabled, true);
    assert.equal(state.activeBannerId, 'img-1');
    assert.equal(state.customBanners.length, 1);

    const serialized = serializeBibleBannerState(state);
    const reloaded = loadBibleBannerState(serialized);
    assert.deepEqual(reloaded, state);

    // Rejects unsafe URLs
    assert.equal(sanitizeBibleBannerImageUrl('javascript:alert(1)'), undefined);
    const rejected = addCustomBibleBanner(state, {
      id: 'bad',
      label: 'Bad',
      kind: 'image',
      value: 'javascript:alert(1)',
      textMode: 'light',
    });
    assert.equal(rejected.customBanners.length, 1);

    // Caps at MAX_CUSTOM_BIBLE_BANNERS
    for (let i = 0; i < MAX_CUSTOM_BIBLE_BANNERS + 5; i++) {
      state = addCustomBibleBanner(state, {
        id: `img-cap-${i}`,
        label: `Banner ${i}`,
        kind: 'image',
        value: `https://example.com/b-${i}.webp`,
        textMode: 'light',
      });
    }
    assert.equal(state.customBanners.length, MAX_CUSTOM_BIBLE_BANNERS);

    // Removing active banner falls back to the next available custom banner
    const activeId = state.activeBannerId!;
    state = removeCustomBibleBanner(state, activeId);
    assert.notEqual(state.activeBannerId, activeId);
    assert.equal(state.customBanners.length, MAX_CUSTOM_BIBLE_BANNERS - 1);
  });

  it('applies color/image banners to CustomVerseSlide and omits fields when disabled', () => {
    const base = {
      reference: 'João 3:16',
      text: 'Porque Deus amou o mundo...',
      version: 'NVI',
      fontScale: 1.1,
    };

    const withoutBanner = applyBibleBannerToVerseSlide(base, null);
    assert.deepEqual(withoutBanner, base);
    assert.equal('backgroundColor' in withoutBanner, false);
    assert.equal('backgroundImageUrl' in withoutBanner, false);

    const withColor = applyBibleBannerToVerseSlide(base, DEFAULT_BIBLE_BANNERS[2]);
    assert.equal(withColor.backgroundColor, '#3B1422');
    assert.equal(withColor.textMode, 'light');
    assert.equal(withColor.backgroundImageUrl, undefined);

    const withImage = applyBibleBannerToVerseSlide(base, {
      id: 'custom-1',
      label: 'Monte',
      kind: 'image',
      value: 'https://example.com/monte.jpg',
      textMode: 'light',
    });
    assert.equal(withImage.backgroundImageUrl, 'https://example.com/monte.jpg');
    assert.equal(withImage.textMode, 'light');
    assert.equal(withImage.backgroundColor, undefined);

    assert.notEqual(getBibleBannerVisualKey(withoutBanner), getBibleBannerVisualKey(withColor));
    assert.notEqual(getBibleBannerVisualKey(withColor), getBibleBannerVisualKey(withImage));
  });
});
