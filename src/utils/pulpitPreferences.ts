export interface PulpitPresentationPrefs {
  showClockAndTimer: boolean;
  showSlidePanel: boolean;
  showBibleControls: boolean;
}

export const PULPIT_PREFS_STORAGE_KEY = 'ide_app_pulpit_presentation_prefs';

export const DEFAULT_PULPIT_PREFS: Readonly<PulpitPresentationPrefs> = {
  showClockAndTimer: true,
  showSlidePanel: true,
  showBibleControls: true,
};

export function loadPulpitPrefs(raw: string | null | undefined): PulpitPresentationPrefs {
  if (!raw || typeof raw !== 'string') {
    return { ...DEFAULT_PULPIT_PREFS };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof PulpitPresentationPrefs, unknown>>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PULPIT_PREFS };
    }
    return {
      showClockAndTimer:
        typeof parsed.showClockAndTimer === 'boolean'
          ? parsed.showClockAndTimer
          : DEFAULT_PULPIT_PREFS.showClockAndTimer,
      showSlidePanel:
        typeof parsed.showSlidePanel === 'boolean'
          ? parsed.showSlidePanel
          : DEFAULT_PULPIT_PREFS.showSlidePanel,
      showBibleControls:
        typeof parsed.showBibleControls === 'boolean'
          ? parsed.showBibleControls
          : DEFAULT_PULPIT_PREFS.showBibleControls,
    };
  } catch {
    return { ...DEFAULT_PULPIT_PREFS };
  }
}

export function serializePulpitPrefs(prefs: PulpitPresentationPrefs): string {
  return JSON.stringify({
    showClockAndTimer: Boolean(prefs.showClockAndTimer),
    showSlidePanel: Boolean(prefs.showSlidePanel),
    showBibleControls: Boolean(prefs.showBibleControls),
  });
}

export function isOutlineOnlyMode(prefs: PulpitPresentationPrefs): boolean {
  return !prefs.showClockAndTimer && !prefs.showSlidePanel && !prefs.showBibleControls;
}

export function setOutlineOnlyMode(outlineOnly: boolean): PulpitPresentationPrefs {
  return {
    showClockAndTimer: !outlineOnly,
    showSlidePanel: !outlineOnly,
    showBibleControls: !outlineOnly,
  };
}

export function updatePulpitPref(
  current: PulpitPresentationPrefs,
  key: keyof PulpitPresentationPrefs,
  value: boolean
): PulpitPresentationPrefs {
  return {
    ...current,
    [key]: Boolean(value),
  };
}
