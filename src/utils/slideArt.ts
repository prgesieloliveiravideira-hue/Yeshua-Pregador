import type { SlideBackgroundPreset, SlideVisualStyle } from '../types';
import bgCinematic from '../assets/images/slide_bg_cinematic_1796850931956.jpg';
import bgAiry from '../assets/images/slide_bg_airy_1796850931661.jpg';
import bgDramatic from '../assets/images/slide_bg_dramatic_1796850931882.jpg';
import bgDocumentary from '../assets/images/slide_bg_documentary_1796850932255.jpg';
import bgMinimal from '../assets/images/slide_bg_minimal_1796850933307.jpg';
import bgHorizon from '../assets/images/slide_bg_horizon_1796850933517.jpg';

export const SLIDE_BACKGROUND_ASSETS: Record<SlideBackgroundPreset, string> = {
  cinematic: bgCinematic,
  airy: bgAiry,
  dramatic: bgDramatic,
  documentary: bgDocumentary,
  minimal: bgMinimal,
  horizon: bgHorizon,
};

export const SLIDE_BACKGROUND_LABELS: Record<SlideBackgroundPreset, string> = {
  cinematic: 'Luz de Santuário',
  airy: 'Luz Natural & Oliveira',
  dramatic: 'Chiaroscuro Sacro',
  documentary: 'Jerusalém ao Entardecer',
  minimal: 'Galeria Minimalista',
  horizon: 'Horizonte Dourado',
};

export function resolveBackgroundImageSrc(
  preset?: SlideBackgroundPreset,
  visualStyle?: SlideVisualStyle
): string | null {
  if (preset && SLIDE_BACKGROUND_ASSETS[preset]) {
    return SLIDE_BACKGROUND_ASSETS[preset];
  }
  switch (visualStyle) {
    case 'airy':
      return SLIDE_BACKGROUND_ASSETS.airy;
    case 'dramatic':
      return SLIDE_BACKGROUND_ASSETS.dramatic;
    case 'documentary':
      return SLIDE_BACKGROUND_ASSETS.documentary;
    case 'minimal_editorial':
      return SLIDE_BACKGROUND_ASSETS.minimal;
    case 'cinematic':
      return SLIDE_BACKGROUND_ASSETS.cinematic;
    default:
      return null;
  }
}
