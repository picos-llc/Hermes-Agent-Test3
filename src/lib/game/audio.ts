class RetroAudio {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private beep(
    freq: number,
    duration: number,
    type: OscillatorType = "square",
    volume = 0.06,
    delay = 0,
  ) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playButton() {
    this.beep(660, 0.05, "square", 0.05);
  }

  playPickUp() {
    this.beep(880, 0.04, "triangle", 0.06);
    this.beep(1174, 0.06, "triangle", 0.06, 0.04);
  }

  playWin(isBig = false) {
    this.beep(523.25, 0.07, "square", 0.06, 0);
    this.beep(659.25, 0.07, "square", 0.06, 0.06);
    this.beep(783.99, 0.09, "square", 0.06, 0.12);
    if (isBig) {
      this.beep(1046.5, 0.18, "square", 0.07, 0.19);
    }
  }

  playDraw() {
    this.beep(440, 0.07, "triangle", 0.05, 0);
    this.beep(440, 0.07, "triangle", 0.05, 0.09);
  }

  playLose() {
    this.beep(260, 0.1, "sawtooth", 0.05, 0);
    this.beep(185, 0.16, "sawtooth", 0.05, 0.09);
  }

  playUpgrade() {
    this.beep(587, 0.05, "triangle", 0.07, 0);
    this.beep(880, 0.08, "triangle", 0.07, 0.05);
    this.beep(1175, 0.12, "triangle", 0.07, 0.11);
  }

  playCollection() {
    this.beep(311, 0.12, "sawtooth", 0.08, 0);
    this.beep(233, 0.18, "sawtooth", 0.08, 0.13);
    this.beep(175, 0.28, "sawtooth", 0.08, 0.28);
  }

  playLucky() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, idx) => {
      this.beep(n, 0.09, "triangle", 0.08, idx * 0.055);
    });
  }
}

export const retroAudio = new RetroAudio();
