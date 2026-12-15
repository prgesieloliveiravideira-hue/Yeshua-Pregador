/**
 * Pure timer logic and color phase transitions for the preacher timer
 * Based on IDE APP specifications:
 * - 0% to 50%: Normal (Verde)
 * - 50% to 80%: Halfway / Attention (Amarelo)
 * - 80% to 100%: Warning / Conclusion (Vermelho)
 * - >100%: Exceeded (Vermelho pulsante + moldura de alerta na tela)
 */

export type TimerPhase = 'normal' | 'halfway' | 'warning' | 'exceeded';

export interface TimerStatus {
  phase: TimerPhase;
  elapsedSeconds: number;
  remainingSeconds: number;
  totalSeconds: number;
  percentage: number;
  isExceeded: boolean;
  extraSeconds: number;
  displayFormatted: string;
}

export function calculateTimerPhase(elapsedSeconds: number, totalSeconds: number): TimerPhase {
  if (totalSeconds <= 0) return 'normal';
  if (elapsedSeconds > totalSeconds) {
    return 'exceeded';
  }
  const ratio = elapsedSeconds / totalSeconds;
  if (ratio >= 0.8) {
    return 'warning';
  }
  if (ratio >= 0.5) {
    return 'halfway';
  }
  return 'normal';
}

export function formatTime(seconds: number): string {
  const abs = Math.abs(Math.floor(seconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const paddedMins = mins.toString().padStart(2, '0');
  const paddedSecs = secs.toString().padStart(2, '0');
  return `${paddedMins}:${paddedSecs}`;
}

export function computeTimerStatus(elapsedSeconds: number, totalSeconds: number): TimerStatus {
  const isExceeded = elapsedSeconds > totalSeconds;
  const remainingSeconds = totalSeconds - elapsedSeconds;
  const phase = calculateTimerPhase(elapsedSeconds, totalSeconds);
  const percentage = totalSeconds > 0 ? Math.min(100, Math.max(0, (elapsedSeconds / totalSeconds) * 100)) : 0;
  const extraSeconds = isExceeded ? elapsedSeconds - totalSeconds : 0;

  let displayFormatted = '';
  if (isExceeded) {
    displayFormatted = `+${formatTime(extraSeconds)}`;
  } else {
    displayFormatted = formatTime(remainingSeconds);
  }

  return {
    phase,
    elapsedSeconds,
    remainingSeconds,
    totalSeconds,
    percentage,
    isExceeded,
    extraSeconds,
    displayFormatted,
  };
}

export interface PhaseVisualConfig {
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  progressBg: string;
  glowColor: string;
  label: string;
  iconType: 'check' | 'alert-triangle' | 'clock' | 'flame';
}

export function getPhaseVisualConfig(phase: TimerPhase): PhaseVisualConfig {
  switch (phase) {
    case 'normal':
      return {
        badgeBg: 'bg-emerald-500/15',
        badgeText: 'text-emerald-400',
        badgeBorder: 'border-emerald-500/40',
        progressBg: 'bg-emerald-500',
        glowColor: 'rgba(16, 185, 129, 0.25)',
        label: 'Ritmo Ideal (0-50%)',
        iconType: 'check',
      };
    case 'halfway':
      return {
        badgeBg: 'bg-amber-500/15',
        badgeText: 'text-amber-400',
        badgeBorder: 'border-amber-500/40',
        progressBg: 'bg-amber-500',
        glowColor: 'rgba(245, 158, 11, 0.25)',
        label: 'Atenção: Metade (>50%)',
        iconType: 'alert-triangle',
      };
    case 'warning':
      return {
        badgeBg: 'bg-rose-500/20',
        badgeText: 'text-rose-400',
        badgeBorder: 'border-rose-500/50',
        progressBg: 'bg-rose-500',
        glowColor: 'rgba(244, 63, 94, 0.35)',
        label: 'Conclusão Urgente (80%)',
        iconType: 'clock',
      };
    case 'exceeded':
      return {
        badgeBg: 'bg-red-600/30',
        badgeText: 'text-red-400 animate-pulse',
        badgeBorder: 'border-red-500',
        progressBg: 'bg-red-600',
        glowColor: 'rgba(239, 68, 68, 0.6)',
        label: 'Tempo Estourado (+)',
        iconType: 'flame',
      };
  }
}

export function calculateTopicTargetSeconds(totalSeconds: number, topicCount: number): number {
  if (topicCount <= 0) return 0;
  return Math.floor(totalSeconds / topicCount);
}
