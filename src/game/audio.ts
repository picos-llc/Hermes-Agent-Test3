import { AUDIO_PROXIMITY_MAX_METERS } from "./constants";

export { AUDIO_PROXIMITY_MAX_METERS };

interface SoundSpec {
  file: string;
  throttleKey: string;
  defaultVolume: number;
  minIntervalMs: number;
  beep: {
    freq: number;
    duration: number;
    type: OscillatorType;
    volume: number;
  };
}

const SOUND_SPECS = {
  button: {
    file: "sounds/button.mp3",
    throttleKey: "button",
    defaultVolume: 0.35,
    minIntervalMs: 50,
    beep: { freq: 660, duration: 0.05, type: "square", volume: 0.05 },
  },
  coin: {
    file: "sounds/coin.mp3",
    throttleKey: "coin",
    defaultVolume: 0.4,
    minIntervalMs: 50,
    beep: { freq: 880, duration: 0.04, type: "triangle", volume: 0.06 },
  },
  win: {
    file: "sounds/win.mp3",
    throttleKey: "win",
    defaultVolume: 0.4,
    minIntervalMs: 100,
    beep: { freq: 523, duration: 0.08, type: "square", volume: 0.06 },
  },
  bigwin: {
    file: "sounds/bigwin.mp3",
    throttleKey: "bigwin",
    defaultVolume: 0.5,
    minIntervalMs: 120,
    beep: { freq: 784, duration: 0.1, type: "square", volume: 0.06 },
  },
  draw: {
    file: "sounds/draw.mp3",
    throttleKey: "draw",
    defaultVolume: 0.3,
    minIntervalMs: 120,
    beep: { freq: 440, duration: 0.07, type: "triangle", volume: 0.05 },
  },
  lose: {
    file: "sounds/lose.mp3",
    throttleKey: "lose",
    defaultVolume: 0.35,
    minIntervalMs: 150,
    beep: { freq: 220, duration: 0.12, type: "sawtooth", volume: 0.05 },
  },
  upgrade: {
    file: "sounds/upgrade.mp3",
    throttleKey: "upgrade",
    defaultVolume: 0.5,
    minIntervalMs: 80,
    beep: { freq: 880, duration: 0.1, type: "triangle", volume: 0.07 },
  },
  alert: {
    file: "sounds/alert.mp3",
    throttleKey: "alert",
    defaultVolume: 0.55,
    minIntervalMs: 500,
    beep: { freq: 233, duration: 0.2, type: "sawtooth", volume: 0.08 },
  },
  fanfare: {
    file: "sounds/fanfare.mp3",
    throttleKey: "fanfare",
    defaultVolume: 0.55,
    minIntervalMs: 200,
    beep: { freq: 1046, duration: 0.15, type: "triangle", volume: 0.08 },
  },
  "roulette-tick": {
    file: "sounds/roulette-tick.mp3",
    throttleKey: "roulette-tick",
    defaultVolume: 0.3,
    minIntervalMs: 45,
    beep: { freq: 980, duration: 0.025, type: "square", volume: 0.03 },
  },
  "roulette-stop": {
    file: "sounds/roulette-stop.mp3",
    throttleKey: "roulette-stop",
    defaultVolume: 0.45,
    minIntervalMs: 80,
    beep: { freq: 520, duration: 0.08, type: "square", volume: 0.05 },
  },
  rouletteTick: {
    file: "sounds/roulette-tick.mp3",
    throttleKey: "roulette-tick",
    defaultVolume: 0.3,
    minIntervalMs: 45,
    beep: { freq: 980, duration: 0.025, type: "square", volume: 0.03 },
  },
  rouletteStop: {
    file: "sounds/roulette-stop.mp3",
    throttleKey: "roulette-stop",
    defaultVolume: 0.45,
    minIntervalMs: 80,
    beep: { freq: 520, duration: 0.08, type: "square", volume: 0.05 },
  },
} as const satisfies Record<string, SoundSpec>;

export type AudioKey = keyof typeof SOUND_SPECS;
export type SoundKey = AudioKey;

export interface AudioPlayOptions {
  distanceMeters?: number;
  force?: boolean;
}

class GameAudio {
  private ctx: AudioContext | null = null;
  private cache = new Map<string, HTMLAudioElement>();
  private lastPlayedAt = new Map<string, number>();
  public muted = false;

  public getBaseUrl(): string {
    if (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) {
      return import.meta.env.BASE_URL;
    }
    return "/";
  }

  public resolveSoundUrl(key: AudioKey): string {
    const base = this.getBaseUrl();
    const prefix = base.endsWith("/") ? base : `${base}/`;
    if (typeof key !== "string" || !Object.hasOwn(SOUND_SPECS, key)) {
      return `${prefix}sounds/${String(key)}.mp3`;
    }
    return `${prefix}${SOUND_SPECS[key].file}`;
  }

  public resetThrottleForTest(): void {
    this.lastPlayedAt.clear();
    this.cache.clear();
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
  ): boolean {
    const ctx = this.getContext();
    if (!ctx) return false;
    try {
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
      return true;
    } catch {
      return false;
    }
  }

  public play(key: AudioKey, options?: AudioPlayOptions): boolean {
    if (this.muted) return false;
    if (typeof key !== "string" || !Object.hasOwn(SOUND_SPECS, key)) {
      return false;
    }

    const spec = SOUND_SPECS[key];

    const force = options?.force ?? false;
    const distance = options?.distanceMeters;
    if (
      !force &&
      distance !== undefined &&
      (!Number.isFinite(distance) || distance > AUDIO_PROXIMITY_MAX_METERS)
    ) {
      return false;
    }

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const prev = this.lastPlayedAt.get(spec.throttleKey) ?? -Infinity;
    if (now - prev < spec.minIntervalMs) {
      return true;
    }

    const distanceFactor =
      !force && distance !== undefined && Number.isFinite(distance)
        ? Math.max(
            0.2,
            1 - (Math.max(0, distance) / AUDIO_PROXIMITY_MAX_METERS) * 0.75,
          )
        : 1;
    const volume = Math.max(0, Math.min(1, spec.defaultVolume * distanceFactor));

    if (typeof Audio === "function") {
      try {
        let base = this.cache.get(spec.throttleKey);
        if (!base || !(base instanceof Audio)) {
          base = new Audio(this.resolveSoundUrl(key));
          base.preload = "auto";
          this.cache.set(spec.throttleKey, base);
        }
        const inst =
          typeof base.cloneNode === "function"
            ? (base.cloneNode(true) as HTMLAudioElement)
            : new Audio(this.resolveSoundUrl(key));
        inst.volume = volume;
        if (typeof inst.play === "function") {
          const result = inst.play();
          if (result && typeof result.catch === "function") {
            result.catch(() => {});
          }
          this.lastPlayedAt.set(spec.throttleKey, now);
          return true;
        }
      } catch {
        // Fallback to Web Audio oscillator below
      }
    }

    const beeped = this.beep(
      spec.beep.freq,
      spec.beep.duration,
      spec.beep.type,
      spec.beep.volume * distanceFactor,
    );
    if (beeped) {
      this.lastPlayedAt.set(spec.throttleKey, now);
    }
    return beeped;
  }

  playButton(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("button", options);
  }

  playPickUp(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("coin", options);
  }

  playRouletteTick(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("roulette-tick", options);
  }

  playRouletteStop(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("roulette-stop", options);
  }

  playWin(
    isBig = false,
    options: AudioPlayOptions = { force: true },
  ): boolean {
    return this.play(isBig ? "bigwin" : "win", options);
  }

  playDraw(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("draw", options);
  }

  playLose(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("lose", options);
  }

  playUpgrade(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("upgrade", options);
  }

  playCollection(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("alert", options);
  }

  playLucky(options: AudioPlayOptions = { force: true }): boolean {
    return this.play("fanfare", options);
  }
}

export const retroAudio = new GameAudio();
