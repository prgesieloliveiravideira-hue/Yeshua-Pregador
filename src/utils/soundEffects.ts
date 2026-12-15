/**
 * Web Audio API synthesizer for preaching timer cues.
 * Reliable, zero-dependency, works offline without external asset loading.
 */

class AudioCuePlayer {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;

  private initContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /**
   * Gentle half-time bell (two soft harmonic tones)
   */
  public playHalfwayChime() {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      this.playTone(523.25, now, 0.4, 0.12); // C5
      this.playTone(659.25, now + 0.15, 0.6, 0.15); // E5
    } catch {
      // Audio autoplay policy fallback
    }
  }

  /**
   * Warning 80% chime (tri-tone gentle notice)
   */
  public playWarningChime() {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      this.playTone(587.33, now, 0.35, 0.14); // D5
      this.playTone(739.99, now + 0.12, 0.35, 0.14); // F#5
      this.playTone(880.0, now + 0.25, 0.6, 0.18); // A5
    } catch {
      // Audio autoplay policy fallback
    }
  }

  /**
   * Time exceeded pulse alert
   */
  public playExceededAlert() {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      this.playTone(440.0, now, 0.25, 0.18); // A4
      this.playTone(440.0, now + 0.2, 0.3, 0.18); // A4
    } catch {
      // Audio autoplay policy fallback
    }
  }

  private playTone(freq: number, start: number, duration: number, gainVal: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(gainVal, start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(start);
    osc.stop(start + duration);
  }
}

export const soundEffects = new AudioCuePlayer();
