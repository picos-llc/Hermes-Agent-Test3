import * as THREE from "three";
import { INITIAL_DEBT, INITIAL_YAKUZA_FUNDS, MAX_MACHINES } from "../../game/constants";
import { formatYen } from "../../game/engine";

export function resolvePublicAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : "/";
  const prefix = base.endsWith("/") ? base : `${base}/`;
  const clean = relativePath.replace(/^\/+/, "");
  return `${prefix}${clean}`;
}

function createCanvas2D(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable");
  }
  return { canvas, ctx };
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createConcreteFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rand = createSeededRandom(20261212);

  ctx.fillStyle = "#181b25";
  ctx.fillRect(0, 0, size, size);

  // Damp moisture patches
  for (let i = 0; i < 14; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 45 + rand() * 110;
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    const dark = rand() > 0.35;
    g.addColorStop(
      0,
      dark ? "rgba(10, 12, 18, 0.42)" : "rgba(42, 47, 64, 0.25)",
    );
    g.addColorStop(1, "rgba(24, 27, 37, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Concrete aggregate speckle
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const shade = 20 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${shade}, ${shade + 3}, ${shade + 10}, ${0.15 + rand() * 0.25})`;
    ctx.fillRect(x, y, 1 + rand() * 2, 1 + rand() * 2);
  }

  // Slab expansion joints (4x4 tileable grid)
  ctx.strokeStyle = "rgba(8, 9, 14, 0.72)";
  ctx.lineWidth = 3;
  const step = size / 4;
  for (let i = 0; i <= 4; i++) {
    const pos = i * step;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
  return texture;
}

export function createConcreteFloorRoughnessTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rand = createSeededRandom(994411);

  // Mid-high roughness concrete base (scalar map -> NoColorSpace)
  ctx.fillStyle = "rgb(208, 208, 208)";
  ctx.fillRect(0, 0, size, size);

  // Darker damp puddles (lower roughness -> subtle overhead light reflections)
  for (let i = 0; i < 10; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 56;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, "rgba(72, 72, 72, 0.75)");
    g.addColorStop(1, "rgba(208, 208, 208, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  for (let i = 0; i < 1400; i++) {
    const v = 130 + Math.floor(rand() * 110);
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.35)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
  return texture;
}

export function createConcreteWallTexture(): THREE.CanvasTexture {
  const size = 512;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rand = createSeededRandom(55108);

  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, "#12101a");
  bg.addColorStop(0.7, "#1b1826");
  bg.addColorStop(1, "#0f0d15");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Formwork vertical & horizontal seams
  ctx.strokeStyle = "rgba(8, 7, 12, 0.65)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const x = (i * size) / 4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  for (let j = 1; j <= 2; j++) {
    const y = (j * size) / 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Tie-rod dimples + subtle concrete grain
  ctx.fillStyle = "rgba(7, 6, 10, 0.7)";
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 3; row++) {
      const cx = col * (size / 4) + size / 8;
      const cy = row * (size / 3) + size / 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (let i = 0; i < 2400; i++) {
    const v = 22 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgba(${v + 4}, ${v}, ${v + 12}, 0.22)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 1);
  return texture;
}

export function createCeilingTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rand = createSeededRandom(314159);

  ctx.fillStyle = "#0e0c14";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = "rgba(22, 19, 31, 0.65)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(i * 64, 0, 10, size);
  }

  for (let i = 0; i < 900; i++) {
    const v = 12 + Math.floor(rand() * 18);
    ctx.fillStyle = `rgba(${v + 2}, ${v}, ${v + 6}, 0.35)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
  return texture;
}

export function createHazardStripeTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = "#eab308";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = "#111827";
  const stripeW = 32;
  for (let x = -size; x < size * 2; x += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + stripeW, 0);
    ctx.lineTo(x + stripeW - size, size);
    ctx.lineTo(x - size, size);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ctx.fillRect(0, size - 26, size, 26);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 1);
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, "rgba(0, 0, 0, 0.68)");
  grad.addColorStop(0.55, "rgba(0, 0, 0, 0.28)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

export function createGlowHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
  grad.addColorStop(0.35, "rgba(255, 230, 150, 0.45)");
  grad.addColorStop(1, "rgba(255, 200, 80, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

export interface BossMonitorSnapshot {
  cash: number;
  debt: number;
  yakuzaFunds: number;
  nextThreshold: number | null;
  alertActive: boolean;
  alertPhase: number;
}

export class BossMonitorCanvas {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  private portraitImage: HTMLImageElement | null = null;
  private imageLoaded = false;
  private disposed = false;
  private lastSignature = "";
  private lastSnapshot: BossMonitorSnapshot = {
    cash: 10,
    debt: INITIAL_DEBT,
    yakuzaFunds: INITIAL_YAKUZA_FUNDS,
    nextThreshold: 100_000,
    alertActive: false,
    alertPhase: 0,
  };

  constructor() {
    const { canvas, ctx } = createCanvas2D(1024, 512);
    this.canvas = canvas;
    this.ctx = ctx;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    this.texture = texture;

    this.loadPortrait();
    this.update(this.lastSnapshot);
  }

  private loadPortrait(): void {
    if (typeof Image === "undefined") return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (this.disposed) return;
      this.imageLoaded = true;
      this.lastSignature = "";
      this.update(this.lastSnapshot);
    };
    img.onerror = () => {
      if (this.disposed) return;
      this.imageLoaded = false;
    };
    img.src = resolvePublicAssetUrl("images/yakuza-boss.webp");
    this.portraitImage = img;
  }

  public update(snapshot: BossMonitorSnapshot): void {
    if (this.disposed) return;
    const phase = snapshot.alertActive ? snapshot.alertPhase : 0;
    const signature = [
      Math.floor(snapshot.cash),
      Math.floor(snapshot.debt),
      Math.floor(snapshot.yakuzaFunds),
      snapshot.nextThreshold ?? -1,
      snapshot.alertActive ? 1 : 0,
      phase,
      this.imageLoaded ? 1 : 0,
    ].join("|");

    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    this.lastSnapshot = { ...snapshot, alertPhase: phase };
    this.draw(this.lastSnapshot);
    this.texture.needsUpdate = true;
  }

  private draw(s: BossMonitorSnapshot): void {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    const pulse = s.alertActive ? 0.5 + 0.5 * Math.sin(s.alertPhase * 1.4) : 0;

    // Screen backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    if (s.alertActive) {
      bgGrad.addColorStop(0, pulse > 0.5 ? "#5a0612" : "#3d040c");
      bgGrad.addColorStop(1, "#1e0207");
    } else {
      bgGrad.addColorStop(0, "#170b12");
      bgGrad.addColorStop(1, "#0b0812");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Outer neon bezel border
    ctx.strokeStyle = s.alertActive
      ? pulse > 0.5
        ? "#ff2a3c"
        : "#ef4444"
      : "#7f1d1d";
    ctx.lineWidth = s.alertActive ? 14 : 8;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    // Left portrait frame
    const fx = 28;
    const fy = 36;
    const fw = 432;
    const fh = 432;

    ctx.fillStyle = "#14060a";
    ctx.fillRect(fx, fy, fw, fh);

    if (this.imageLoaded && this.portraitImage) {
      ctx.drawImage(this.portraitImage, fx, fy, fw, fh);
    } else {
      // Stylized fallback silhouette before texture finishes loading
      const pGrad = ctx.createRadialGradient(
        fx + fw * 0.5,
        fy + fh * 0.45,
        30,
        fx + fw * 0.5,
        fy + fh * 0.5,
        240,
      );
      pGrad.addColorStop(0, "#7f1d1d");
      pGrad.addColorStop(1, "#1c080d");
      ctx.fillStyle = pGrad;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = "#fbbf24";
      ctx.font = "900 32px 'Noto Sans JP', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("黒龍金融 社長", fx + fw * 0.5, fy + fh * 0.52);
    }

    if (s.alertActive) {
      ctx.fillStyle = `rgba(239, 30, 48, ${0.26 + pulse * 0.22})`;
      ctx.fillRect(fx, fy, fw, fh);
    }

    ctx.strokeStyle = s.alertActive ? "#ff4d5a" : "#d97706";
    ctx.lineWidth = 4;
    ctx.strokeRect(fx, fy, fw, fh);

    // Portrait bottom nameplate
    ctx.fillStyle = s.alertActive ? "rgba(185, 28, 28, 0.92)" : "rgba(15, 10, 18, 0.88)";
    ctx.fillRect(fx, fy + fh - 52, fw, 52);
    ctx.fillStyle = "#fde047";
    ctx.font = "900 24px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("黒龍金融 // 闇金社長", fx + fw * 0.5, fy + fh - 17);

    // Right telemetry column
    const rx = 492;
    const rw = w - rx - 32;

    // Status header bar
    ctx.fillStyle = s.alertActive
      ? pulse > 0.5
        ? "#ef4444"
        : "#b91c1c"
      : "#27131d";
    ctx.fillRect(rx, 36, rw, 60);
    ctx.strokeStyle = s.alertActive ? "#fecaca" : "#991b1b";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, 36, rw, 60);

    ctx.fillStyle = s.alertActive ? "#ffffff" : "#f87171";
    ctx.font = "900 28px 'Noto Sans JP', monospace";
    ctx.textAlign = "left";
    ctx.fillText(
      s.alertActive
        ? "!! 取り立て執行中 // COLLECTION !!"
        : "SURVEILLANCE // 闇金監視中",
      rx + 18,
      76,
    );

    // Debt block
    ctx.fillStyle = "#fda4af";
    ctx.font = "700 22px 'Noto Sans JP', sans-serif";
    ctx.fillText("借金残高", rx, 140);
    ctx.fillStyle = s.debt <= 0 ? "#34d399" : "#fb7185";
    ctx.font = "900 40px monospace";
    ctx.fillText(formatYen(s.debt), rx, 184);

    const debtRatio = Math.max(0, Math.min(1, s.debt / INITIAL_DEBT));
    ctx.fillStyle = "#26121b";
    ctx.fillRect(rx, 198, rw, 16);
    ctx.fillStyle = s.debt <= 0 ? "#10b981" : "#f43f5e";
    ctx.fillRect(rx, 198, rw * debtRatio, 16);

    // Yakuza funds block
    ctx.fillStyle = "#fcd34d";
    ctx.font = "700 22px 'Noto Sans JP', sans-serif";
    ctx.fillText("闇金総資金", rx, 260);
    ctx.fillStyle = "#fbbf24";
    ctx.font = "900 40px monospace";
    ctx.fillText(formatYen(s.yakuzaFunds), rx, 304);

    const yakuzaRatio = Math.max(
      0,
      Math.min(1, s.yakuzaFunds / INITIAL_YAKUZA_FUNDS),
    );
    ctx.fillStyle = "#241b10";
    ctx.fillRect(rx, 318, rw, 16);
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(rx, 318, rw * yakuzaRatio, 16);

    // Collection threshold & cash box
    ctx.fillStyle = s.alertActive ? "rgba(153, 27, 27, 0.72)" : "#16111f";
    ctx.fillRect(rx, 358, rw, 110);
    ctx.strokeStyle = s.alertActive ? "#f87171" : "#4c1d2e";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, 358, rw, 110);

    ctx.fillStyle = "#e2e8f0";
    ctx.font = "700 22px 'Noto Sans JP', sans-serif";
    ctx.fillText(
      `取り立てライン: ${s.nextThreshold !== null ? formatYen(s.nextThreshold) : "借金完済！"}`,
      rx + 18,
      400,
    );
    ctx.fillStyle = "#34d399";
    ctx.font = "900 24px monospace";
    ctx.fillText(`所持現金: ${formatYen(s.cash)}`, rx + 18, 444);

    // Subtle CRT scanlines
    ctx.fillStyle = s.alertActive
      ? "rgba(255, 60, 80, 0.08)"
      : "rgba(0, 0, 0, 0.16)";
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 2);
    }

    if (s.alertActive) {
      ctx.fillStyle = `rgba(255, 30, 50, ${0.18 + pulse * 0.14})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.portraitImage) {
      this.portraitImage.onload = null;
      this.portraitImage.onerror = null;
      this.portraitImage = null;
    }
    this.texture.dispose();
  }
}

export interface TerminalScreenSnapshot {
  cash: number;
  machineCount: number;
  debt: number;
  targeted: boolean;
}

export class TerminalScreenCanvas {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  private disposed = false;
  private lastSignature = "";

  constructor() {
    const { canvas, ctx } = createCanvas2D(512, 384);
    this.canvas = canvas;
    this.ctx = ctx;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    this.texture = texture;

    this.update({
      cash: 10,
      machineCount: 1,
      debt: INITIAL_DEBT,
      targeted: false,
    });
  }

  public update(snapshot: TerminalScreenSnapshot): void {
    if (this.disposed) return;
    const sig = [
      Math.floor(snapshot.cash),
      snapshot.machineCount,
      Math.floor(snapshot.debt),
      snapshot.targeted ? 1 : 0,
    ].join("|");
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;
    this.draw(snapshot);
    this.texture.needsUpdate = true;
  }

  private draw(s: TerminalScreenSnapshot): void {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = s.targeted ? "#052016" : "#03120b";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = s.targeted ? "#34d399" : "#065f46";
    ctx.lineWidth = s.targeted ? 8 : 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Header
    ctx.fillStyle = "#064e3b";
    ctx.fillRect(16, 16, w - 32, 52);
    ctx.fillStyle = "#6ee7b7";
    ctx.font = "900 22px monospace";
    ctx.textAlign = "left";
    ctx.fillText("JANKEN-OS // 魔改造・増設端末", 28, 50);

    // Telemetry lines
    ctx.fillStyle = "#a7f3d0";
    ctx.font = "700 22px 'Noto Sans JP', monospace";
    ctx.fillText(`手持ち現金: ${formatYen(s.cash)}`, 28, 126);

    ctx.fillStyle = "#fbbf24";
    ctx.fillText(
      `稼働筐体: ${s.machineCount} / ${MAX_MACHINES} 台`,
      28,
      180,
    );

    ctx.fillStyle = s.debt <= 0 ? "#34d399" : "#fb7185";
    ctx.fillText(`借金残高: ${formatYen(s.debt)}`, 28, 234);

    // Action prompt footer
    ctx.fillStyle = s.targeted ? "#10b981" : "#064e3b";
    ctx.fillRect(24, 286, w - 48, 68);
    ctx.fillStyle = s.targeted ? "#022c22" : "#6ee7b7";
    ctx.font = "900 24px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("[E / CLICK] 接続して魔改造", w / 2, 329);

    ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 2);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.texture.dispose();
  }
}
