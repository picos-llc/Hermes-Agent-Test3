const SOUND_FILES = {
  button: "sounds/button.mp3",
  coin: "sounds/coin.mp3",
  win: "sounds/win.mp3",
  bigwin: "sounds/bigwin.mp3",
  draw: "sounds/draw.mp3",
  lose: "sounds/lose.mp3",
  upgrade: "sounds/upgrade.mp3",
  alert: "sounds/alert.mp3",
  fanfare: "sounds/fanfare.mp3",
  rouletteTick: "sounds/roulette-tick.mp3",
  rouletteStop: "sounds/roulette-stop.mp3",
} as const;

type SoundKey = keyof typeof SOUND_FILES;

class GameAudio {
  private ctx: AudioContext | null = null;
  private cache = new Map<SoundKey, HTMLAudioElement>();
  private lastPlayedAt = new Map<SoundKey, number>();
  public muted = false;

  private getBaseUrl(): string {
    if (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) {
      return import.meta.env.BASE_URL;
    }
    return "/";
  }

  private playFile(key: SoundKey, volume = 0.45, minIntervalMs = 60): boolean {
    if (this.muted || typeof window === "undefined") return false;
    const now = performance.now();
    const prev = this.lastPlayedAt.get(key) ?? 0;
    if (now - prev < minIntervalMs) return true;
    this.lastPlayedAt.set(key, now);

    try {
      let base = this.cache.get(key);
      if (!base) {
        base = new Audio(`${this.getBaseUrl()}${SOUND_FILES[key]}`);
        base.preload = "auto";
        this.cache.set(key, base);
      }
      const inst = base.cloneNode(true) as HTMLAudioElement;
      inst.volume = Math.max(0, Math.min(1, volume));
      inst.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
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
    volume = 0.05,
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
    if (!this.playFile("button", 0.35, 50)) {
      this.beep(660, 0.05, "square", 0.05);
    }
  }

  playPickUp() {
    if (!this.playFile("coin", 0.4, 50)) {
      this.beep(880, 0.04, "triangle", 0.06);
    }
  }

  playRouletteTick() {
    if (!this.playFile("rouletteTick", 0.3, 45)) {
      this.beep(980, 0.025, "square", 0.03);
    }
  }

  playRouletteStop() {
    if (!this.playFile("rouletteStop", 0.45, 80)) {
      this.beep(520, 0.08, "square", 0.05);
    }
  }

  playWin(isBig = false) {
    if (isBig) {
      if (!this.playFile("bigwin", 0.5, 120)) {
        this.beep(784, 0.1, "square", 0.06);
      }
    } else if (!this.playFile("win", 0.4, 100)) {
      this.beep(523, 0.08, "square", 0.06);
    }
  }

  playDraw() {
    if (!this.playFile("draw", 0.3, 120)) {
      this.beep(440, 0.07, "triangle", 0.05);
    }
  }

  playLose() {
    if (!this.playFile("lose", 0.35, 150)) {
      this.beep(220, 0.12, "sawtooth", 0.05);
    }
  }

  playUpgrade() {
    if (!this.playFile("upgrade", 0.5, 80)) {
      this.beep(880, 0.1, "triangle", 0.07);
    }
  }

  playCollection() {
    if (!this.playFile("alert", 0.55, 500)) {
      this.beep(233, 0.2, "sawtooth", 0.08);
    }
  }

  playLucky() {
    if (!this.playFile("fanfare", 0.55, 200)) {
      this.beep(1046, 0.15, "triangle", 0.08);
    }
  }
}

export const retroAudio = new GameAudio();
