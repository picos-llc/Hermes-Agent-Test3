import * as THREE from "three";
import { ROULETTE_WEDGES } from "../../game/constants";
import type { Hand, MachineState } from "../../game/types";

export const ROULETTE_WEDGE_COUNT = 12;
export const ROULETTE_WEDGE_VALUES = ROULETTE_WEDGES;
export const FACEPLATE_SIZE_METERS = 0.49;
export const FACEPLATE_CANVAS_SIZE = 1024;
export const FACEPLATE_ROULETTE_CENTER_PX = { x: 512, y: 558 } as const;

export const BODY_ATLAS_CANVAS_WIDTH = 2048;
export const BODY_ATLAS_CANVAS_HEIGHT = 1024;
export const BODY_ATLAS_PAD_NORM = 0.02; // 2% inner margin inside each quadrant
export const BODY_ATLAS_PAD_U = 0.01; // 0.02 * 0.5 quadrant width
export const BODY_ATLAS_PAD_V = 0.01; // 0.02 * 0.5 quadrant height
export const DECK_PANEL_WIDTH_METERS = 0.5;
export const DECK_PANEL_STRIP_LENGTH_METERS = 0.1457;
export const DOOR_PANEL_WIDTH_METERS = 0.45;
export const DOOR_PANEL_HEIGHT_METERS = 0.68;

export const HINT_LCD_ATLAS_WIDTH = 512;
export const HINT_LCD_ATLAS_HEIGHT = 640;
export const HINT_LCD_CELL_WIDTH = 256;
export const HINT_LCD_CELL_HEIGHT = 128;
export const HINT_LCD_COLS = 2;
export const HINT_LCD_ROWS = 5;
export const HINT_LCD_MAX_SLOTS = HINT_LCD_COLS * HINT_LCD_ROWS;

export function faceplatePxToLocal(
  px: number,
  py: number,
): { x: number; y: number } {
  return {
    x: (px / FACEPLATE_CANVAS_SIZE - 0.5) * FACEPLATE_SIZE_METERS,
    y: (0.5 - py / FACEPLATE_CANVAS_SIZE) * FACEPLATE_SIZE_METERS,
  };
}

export const FACEPLATE_ROULETTE_CENTER_LOCAL = faceplatePxToLocal(
  FACEPLATE_ROULETTE_CENTER_PX.x,
  FACEPLATE_ROULETTE_CENTER_PX.y,
);

export const FACEPLATE_ROULETTE_INNER_RADIUS = (197 / FACEPLATE_CANVAS_SIZE) * FACEPLATE_SIZE_METERS; // ~0.0943m
export const FACEPLATE_ROULETTE_OUTER_RADIUS = (313 / FACEPLATE_CANVAS_SIZE) * FACEPLATE_SIZE_METERS; // ~0.1498m

export interface FaceplateLampSpec {
  id: "topLeftWin" | "topRightWin" | "bottomLeftLose" | "bottomRightDraw";
  outcome: "win" | "lose" | "draw";
  px: number;
  py: number;
  localX: number;
  localY: number;
  width: number;
  height: number;
  color: string;
}

function makeLampSpec(
  id: FaceplateLampSpec["id"],
  outcome: FaceplateLampSpec["outcome"],
  px: number,
  py: number,
  width: number,
  height: number,
  color: string,
): FaceplateLampSpec {
  const local = faceplatePxToLocal(px, py);
  return {
    id,
    outcome,
    px,
    py,
    localX: local.x,
    localY: local.y,
    width,
    height,
    color,
  };
}

export const FACEPLATE_LAMP_SPECS: readonly FaceplateLampSpec[] = [
  makeLampSpec("topLeftWin", "win", 190, 304, 0.15, 0.125, "#fde047"),
  makeLampSpec("topRightWin", "win", 834, 304, 0.15, 0.125, "#fde047"),
  makeLampSpec("bottomLeftLose", "lose", 190, 805, 0.135, 0.135, "#ef4444"),
  makeLampSpec("bottomRightDraw", "draw", 834, 805, 0.135, 0.135, "#38bdf8"),
] as const;

export function getRouletteWedgeAngles(index: number): {
  canvasCenterRad: number;
  canvasStartRad: number;
  canvasEndRad: number;
  threeRotZRad: number;
} {
  const idx = ((Math.floor(index) % ROULETTE_WEDGE_COUNT) + ROULETTE_WEDGE_COUNT) % ROULETTE_WEDGE_COUNT;
  const step = Math.PI / 6;
  const halfStep = Math.PI / 12;
  const canvasCenterRad = -Math.PI / 2 + idx * step;
  return {
    canvasCenterRad,
    canvasStartRad: canvasCenterRad - halfStep,
    canvasEndRad: canvasCenterRad + halfStep,
    // Canonical RingGeometry(..., -Math.PI/12, Math.PI/6) starts centered at +X (3 o'clock).
    // Rotating by +PI/2 - idx*(PI/6) places idx=0 at +Y (12 o'clock) and sweeps clockwise.
    threeRotZRad: Math.PI / 2 - idx * step,
  };
}

const HAND_JA_LABELS: Record<Hand, string> = {
  rock: "グー",
  scissors: "チョキ",
  paper: "パー",
};

function createCanvas2D(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx =
    typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  return { canvas, ctx };
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawLightningBolt(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = "#fde047";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#b45309";
  ctx.stroke();
}

function drawCartoonOpenHand(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  mirrorX: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (mirrorX) ctx.scale(-1, 1);
  ctx.scale(scale, scale);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";

  // Cartoon 5-finger open palm matching vintage faceplate corner motifs
  ctx.beginPath();
  ctx.moveTo(-26, 46);
  ctx.quadraticCurveTo(-48, 20, -64, -8);
  ctx.quadraticCurveTo(-72, -22, -55, -26);
  ctx.quadraticCurveTo(-40, -18, -32, -4);
  ctx.lineTo(-42, -52);
  ctx.quadraticCurveTo(-44, -68, -28, -68);
  ctx.quadraticCurveTo(-16, -66, -15, -34);
  ctx.lineTo(-12, -74);
  ctx.quadraticCurveTo(-10, -88, 6, -86);
  ctx.quadraticCurveTo(18, -82, 14, -36);
  ctx.lineTo(26, -70);
  ctx.quadraticCurveTo(34, -82, 46, -74);
  ctx.quadraticCurveTo(54, -64, 38, -24);
  ctx.lineTo(54, -44);
  ctx.quadraticCurveTo(66, -50, 72, -36);
  ctx.quadraticCurveTo(72, -20, 44, 18);
  ctx.quadraticCurveTo(36, 44, 24, 52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawHeartMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size, size);

  ctx.beginPath();
  ctx.moveTo(0, 46);
  ctx.bezierCurveTo(-56, 14, -68, -28, -36, -48);
  ctx.bezierCurveTo(-16, -60, 0, -40, 0, -24);
  ctx.bezierCurveTo(0, -40, 16, -60, 36, -48);
  ctx.bezierCurveTo(68, -28, 56, 14, 0, 46);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -52, 0, 46);
  grad.addColorStop(0, "#ef4444");
  grad.addColorStop(1, "#b91c1c");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#7f1d1d";
  ctx.stroke();

  ctx.restore();
}

function drawDeckHandIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hand: Hand,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#052e16";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";

  if (hand === "rock") {
    drawRoundedRectPath(ctx, -20, -14, 40, 34, 12);
    ctx.fill();
    ctx.stroke();
    for (let i = -1; i <= 1; i++) {
      drawRoundedRectPath(ctx, i * 11 - 5, -24, 10, 18, 4);
      ctx.fill();
      ctx.stroke();
    }
    drawRoundedRectPath(ctx, -25, -4, 12, 16, 5);
    ctx.fill();
    ctx.stroke();
  } else if (hand === "scissors") {
    drawRoundedRectPath(ctx, -18, -6, 36, 28, 11);
    ctx.fill();
    ctx.stroke();
    // Two raised V fingers
    ctx.save();
    ctx.rotate(-0.22);
    drawRoundedRectPath(ctx, -12, -36, 11, 32, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.rotate(0.24);
    drawRoundedRectPath(ctx, 2, -36, 11, 32, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    drawRoundedRectPath(ctx, -18, -8, 36, 30, 12);
    ctx.fill();
    ctx.stroke();
    const fingers: readonly [number, number, number][] = [
      [-16, -30, -0.18],
      [-7, -36, -0.06],
      [3, -36, 0.06],
      [12, -30, 0.18],
    ];
    for (const [fx, fy, rot] of fingers) {
      ctx.save();
      ctx.translate(fx, fy + 16);
      ctx.rotate(rot);
      drawRoundedRectPath(ctx, -4, -18, 8, 24, 4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(-22, 6);
    ctx.rotate(-0.65);
    drawRoundedRectPath(ctx, -4, -14, 8, 20, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function createFaceplateTexture(): THREE.CanvasTexture {
  const S = FACEPLATE_CANVAS_SIZE;
  const { canvas, ctx } = createCanvas2D(S, S);

  if (ctx) {
    // Cool off-white acrylic plate base
    const plateGrad = ctx.createLinearGradient(0, 0, 0, S);
    plateGrad.addColorStop(0, "#f8fafc");
    plateGrad.addColorStop(0.5, "#f1f5f9");
    plateGrad.addColorStop(1, "#e2e8f0");
    ctx.fillStyle = plateGrad;
    ctx.fillRect(0, 0, S, S);

    // Outer light-blue border + inner dark-green border
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 28;
    ctx.strokeRect(14, 14, S - 28, S - 28);

    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4;
    ctx.strokeRect(29, 29, S - 58, S - 58);

    ctx.strokeStyle = "#15803d";
    ctx.lineWidth = 18;
    ctx.strokeRect(40, 40, S - 80, S - 80);

    ctx.strokeStyle = "#052e16";
    ctx.lineWidth = 3;
    ctx.strokeRect(50, 50, S - 100, S - 100);

    // Top-left title: ジャンケンマン + フィーバー
    ctx.save();
    ctx.translate(78, 128);
    ctx.rotate(-0.045);
    ctx.font = "900 66px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 12;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeText("ジャンケンマン", 0, 0);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#111827";
    ctx.strokeText("ジャンケンマン", 0, 0);
    ctx.fillStyle = "#dc2626";
    ctx.fillText("ジャンケンマン", 0, 0);

    ctx.font = "900 40px 'Noto Sans JP', sans-serif";
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#111827";
    ctx.strokeText("フィーバー", 242, 54);
    ctx.fillStyle = "#ef4444";
    ctx.fillText("フィーバー", 242, 54);
    ctx.restore();

    // Top-right JP badge on dark-green square & yellow starburst
    ctx.save();
    drawRoundedRectPath(ctx, 646, 62, 298, 144, 14);
    ctx.fillStyle = "#15803d";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#052e16";
    ctx.stroke();

    // Starburst behind JP
    const burstCx = 795;
    const burstCy = 134;
    ctx.beginPath();
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i * Math.PI) / spikes;
      const rad = i % 2 === 0 ? 116 : 58;
      const bx = burstCx + Math.cos(ang) * rad * 1.15;
      const by = burstCy + Math.sin(ang) * rad * 0.62;
      if (i === 0) ctx.moveTo(bx, by);
      else ctx.lineTo(bx, by);
    }
    ctx.closePath();
    ctx.fillStyle = "#facc15";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#b45309";
    ctx.stroke();

    ctx.font = "900 108px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#0f172a";
    ctx.strokeText("JP", burstCx + 6, burstCy + 8);
    ctx.fillStyle = "#fde047";
    ctx.fillText("JP", burstCx + 6, burstCy + 8);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#111827";
    ctx.strokeText("JP", burstCx, burstCy + 2);
    ctx.fillStyle = "#dc2626";
    ctx.fillText("JP", burstCx, burstCy + 2);
    ctx.restore();

    // Lightning bolts (9 o'clock, 3 o'clock, and 12 o'clock top center)
    drawLightningBolt(ctx, [
      [58, 540],
      [152, 534],
      [136, 552],
      [212, 558],
      [130, 582],
      [146, 566],
      [58, 574],
    ]);
    drawLightningBolt(ctx, [
      [966, 540],
      [872, 534],
      [888, 552],
      [812, 558],
      [894, 582],
      [878, 566],
      [966, 574],
    ]);
    drawLightningBolt(ctx, [
      [482, 162],
      [544, 162],
      [524, 212],
      [554, 212],
      [512, 268],
      [476, 212],
      [502, 212],
    ]);

    // 4 Corner Motifs matching FACEPLATE_LAMP_SPECS
    // Top-left かち + open hand
    drawCartoonOpenHand(ctx, 198, 298, 1.05, false);
    ctx.font = "900 42px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeText("か", 162, 310);
    ctx.strokeText("ち", 198, 344);
    ctx.fillStyle = "#dc2626";
    ctx.fillText("か", 162, 310);
    ctx.fillText("ち", 198, 344);

    // Top-right かち + open hand
    drawCartoonOpenHand(ctx, 826, 298, 1.05, true);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeText("か", 862, 310);
    ctx.strokeText("ち", 826, 344);
    ctx.fillStyle = "#dc2626";
    ctx.fillText("か", 862, 310);
    ctx.fillText("ち", 826, 344);

    // Bottom-left まけ + red heart
    drawHeartMotif(ctx, 190, 805, 1.48);
    ctx.font = "900 42px 'Noto Sans JP', sans-serif";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#7f1d1d";
    ctx.strokeText("ま", 174, 782);
    ctx.strokeText("け", 204, 826);
    ctx.fillStyle = "#ffffff";
    ctx.fillText("ま", 174, 782);
    ctx.fillText("け", 204, 826);

    // Bottom-right あいこ + red heart
    drawHeartMotif(ctx, 834, 805, 1.48);
    ctx.font = "900 36px 'Noto Sans JP', sans-serif";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#7f1d1d";
    ctx.strokeText("あ", 834, 768);
    ctx.strokeText("い", 822, 806);
    ctx.strokeText("こ", 844, 842);
    ctx.fillStyle = "#ffffff";
    ctx.fillText("あ", 834, 768);
    ctx.fillText("い", 822, 806);
    ctx.fillText("こ", 844, 842);

    // Fixed 12-wedge roulette ring centered at (512, 558)
    const cx = FACEPLATE_ROULETTE_CENTER_PX.x;
    const cy = FACEPLATE_ROULETTE_CENTER_PX.y;
    const rInner = 197;
    const rOuter = 313;

    // Outer green frame
    ctx.beginPath();
    ctx.arc(cx, cy, 330, 0, Math.PI * 2);
    ctx.fillStyle = "#16a34a";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#052e16";
    ctx.stroke();

    // 12 wedges clockwise from 12 o'clock
    for (let idx = 0; idx < ROULETTE_WEDGE_COUNT; idx++) {
      const val = ROULETTE_WEDGE_VALUES[idx];
      const { canvasCenterRad, canvasStartRad, canvasEndRad } =
        getRouletteWedgeAngles(idx);
      const isEven = idx % 2 === 0;

      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, canvasStartRad, canvasEndRad, false);
      ctx.arc(cx, cy, rInner, canvasEndRad, canvasStartRad, true);
      ctx.closePath();

      ctx.fillStyle = isEven ? "#dc2626" : "#facc15";
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#111827";
      ctx.stroke();

      // Text inside wedge
      if (idx === 0) {
        // 12 o'clock JP + white-framed black 50
        ctx.save();
        ctx.translate(cx, cy - 282);
        ctx.font = "900 32px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#111827";
        ctx.strokeText("JP", 0, 0);
        ctx.fillStyle = "#fde047";
        ctx.fillText("JP", 0, 0);
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, cx - 36, cy - 252, 72, 42, 6);
        ctx.fillStyle = "#0f172a";
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.font = "900 34px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(String(val), cx, cy - 230);
        ctx.restore();
      } else if (idx === 6) {
        // 6 o'clock upright 16
        ctx.save();
        ctx.translate(cx, cy + 256);
        ctx.font = "900 54px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 6;
        ctx.strokeStyle = "#111827";
        ctx.strokeText(String(val), 0, 0);
        ctx.fillStyle = "#fde047";
        ctx.fillText(String(val), 0, 0);
        ctx.restore();
      } else {
        const textR = 256;
        const tx = cx + Math.cos(canvasCenterRad) * textR;
        const ty = cy + Math.sin(canvasCenterRad) * textR;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(canvasCenterRad + Math.PI / 2);
        ctx.font = "900 54px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 5;
        ctx.strokeStyle = isEven ? "#111827" : "#7f1d1d";
        ctx.strokeText(String(val), 0, 0);
        ctx.fillStyle = isEven ? "#fde047" : "#dc2626";
        ctx.fillText(String(val), 0, 0);
        ctx.restore();
      }
    }

    // Inner green frame
    ctx.beginPath();
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
    ctx.lineWidth = 14;
    ctx.strokeStyle = "#16a34a";
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#052e16";
    ctx.stroke();

    // Dark smoked center LED disc
    ctx.beginPath();
    ctx.arc(cx, cy, 186, 0, Math.PI * 2);
    ctx.fillStyle = "#090b10";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#1e293b";
    ctx.stroke();

    // Micro credit
    ctx.fillStyle = "#334155";
    ctx.font = "700 18px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("© 闇金逆襲", 512, 954);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createBodyAtlasTexture(): THREE.CanvasTexture {
  const W = BODY_ATLAS_CANVAS_WIDTH;
  const H = BODY_ATLAS_CANVAS_HEIGHT;
  const QW = W / 2; // 1024
  const QH = H / 2; // 512
  const padX = Math.round(W * BODY_ATLAS_PAD_U); // 20 px
  const padY = Math.round(H * BODY_ATLAS_PAD_V); // 10 px
  const { canvas, ctx } = createCanvas2D(W, H);
  const rand = createSeededRandom(19850428);

  if (ctx) {
    // ------------------------------------------------------------------
    // [TL: x 0..1024, y 0..512] Weathered cream-ivory steel sheet body
    // ------------------------------------------------------------------
    const steelGrad = ctx.createLinearGradient(0, 0, QW, QH);
    steelGrad.addColorStop(0, "#EFECE0");
    steelGrad.addColorStop(0.55, "#EAE5D6");
    steelGrad.addColorStop(1, "#DED8C5");
    ctx.fillStyle = steelGrad;
    ctx.fillRect(0, 0, QW, QH);

    // Fine painted steel grain
    for (let i = 0; i < 1800; i++) {
      const x = rand() * QW;
      const y = rand() * QH;
      const shade =
        rand() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(65,55,42,0.04)";
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle primer/paint chips along quadrant perimeter (vintage patina)
    for (let i = 0; i < 55; i++) {
      const edgePick = Math.floor(rand() * 4);
      let cx = 40 + rand() * (QW - 80);
      let cy = 20 + rand() * (QH - 40);
      if (edgePick === 0) cx = 28 + rand() * 14;
      else if (edgePick === 1) cx = QW - 28 - rand() * 14;
      else if (edgePick === 2) cy = 14 + rand() * 8;
      else cy = QH - 14 - rand() * 8;
      ctx.fillStyle = rand() > 0.4 ? "#5c5244" : "#7d6f5d";
      ctx.fillRect(cx, cy, 2 + rand() * 3.5, 1 + rand() * 1.6);
    }

    // ------------------------------------------------------------------
    // [TR: x 1024..2048, y 0..512] Hazard Control Deck + Bullnose Lip
    // Exact meter-to-pixel mapping for 0.50m x 0.1457m continuous deck/lip strip
    // ------------------------------------------------------------------
    const dx0 = QW + padX;
    const dy0 = padY;
    const dw = QW - padX * 2; // 984 px
    const dh = QH - padY * 2; // 492 px

    ctx.fillStyle = "#EAE5D6";
    ctx.fillRect(QW, 0, QW, QH);

    // Draw inside 3D-meter space (mx in [0, 0.50], my in [0, 0.1457]) so ALL text/circles
    // have zero aspect distortion in 3D!
    const pxPerMeterDeckX = dw / DECK_PANEL_WIDTH_METERS;
    const pxPerMeterDeckY = dh / DECK_PANEL_STRIP_LENGTH_METERS;

    ctx.save();
    ctx.beginPath();
    ctx.rect(dx0, dy0, dw, dh);
    ctx.clip();
    ctx.translate(dx0, dy0);
    ctx.scale(pxPerMeterDeckX, pxPerMeterDeckY);

    // Red & white diagonal hazard stripe border
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, DECK_PANEL_WIDTH_METERS, DECK_PANEL_STRIP_LENGTH_METERS);
    ctx.fillStyle = "#dc2626";
    const stripeW = 0.016;
    const shear = 0.032;
    for (
      let x = -0.08;
      x < DECK_PANEL_WIDTH_METERS + 0.08;
      x += stripeW * 2
    ) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + stripeW, 0);
      ctx.lineTo(x + stripeW - shear, DECK_PANEL_STRIP_LENGTH_METERS);
      ctx.lineTo(x - shear, DECK_PANEL_STRIP_LENGTH_METERS);
      ctx.closePath();
      ctx.fill();
    }

    // Inner cream control deck plate spanning top sloped face + upper bullnose
    const plateX = 0.011;
    const plateY = 0.007;
    const plateW = DECK_PANEL_WIDTH_METERS - 0.022;
    const plateH = 0.104;
    drawRoundedRectPath(ctx, plateX, plateY, plateW, plateH, 0.004);
    ctx.fillStyle = "#f4edd4";
    ctx.fill();
    ctx.lineWidth = 0.0018;
    ctx.strokeStyle = "#7f1d1d";
    ctx.stroke();

    // Clean lower front-lip cream strip behind the 3 red hand pills
    drawRoundedRectPath(ctx, 0.165, 0.114, 0.295, 0.026, 0.004);
    ctx.fillStyle = "#f4edd4";
    ctx.fill();
    ctx.lineWidth = 0.0015;
    ctx.strokeStyle = "#7f1d1d";
    ctx.stroke();

    // 4 Corner screws
    const screws: readonly [number, number][] = [
      [0.006, 0.004],
      [DECK_PANEL_WIDTH_METERS - 0.006, 0.004],
      [0.006, DECK_PANEL_STRIP_LENGTH_METERS - 0.005],
      [DECK_PANEL_WIDTH_METERS - 0.006, DECK_PANEL_STRIP_LENGTH_METERS - 0.005],
    ];
    for (const [sx, sy] of screws) {
      ctx.beginPath();
      ctx.arc(sx, sy, 0.0032, 0, Math.PI * 2);
      ctx.fillStyle = "#94a3b8";
      ctx.fill();
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 0.001;
      ctx.stroke();
    }

    // Left yellow "あそびかた" instruction panel on flat sloped deck (mx 0.018..0.165, my 0.011..0.107)
    const howX = 0.018;
    const howW = 0.146;
    const howY = 0.011;
    const howH = 0.096;
    drawRoundedRectPath(ctx, howX, howY, howW, howH, 0.004);
    ctx.fillStyle = "#facc15";
    ctx.fill();
    ctx.lineWidth = 0.002;
    ctx.strokeStyle = "#92400e";
    ctx.stroke();

    // Red header pill + crisp white "あそびかた"
    drawRoundedRectPath(ctx, howX + 0.005, howY + 0.004, howW - 0.01, 0.022, 0.003);
    ctx.fillStyle = "#dc2626";
    ctx.fill();

    // Temporarily work in high-res text units (1 unit = 1 mm -> 1000 units = 1 meter)
    // so font sizes are standard legible pixel integers (11..16) without floating-point font bugs!
    ctx.save();
    ctx.scale(0.001, 0.001); // 1 unit = 1 mm in 3D space

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 14px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("あそびかた", (howX + howW * 0.5) * 1000, (howY + 0.015) * 1000);

    ctx.fillStyle = "#451a03";
    ctx.font = "900 12px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("1.コイン投入", (howX + 0.008) * 1000, (howY + 0.036) * 1000);
    ctx.fillText("2.手をえらぶ", (howX + 0.008) * 1000, (howY + 0.053) * 1000);
    ctx.fillText("3.勝てば倍率", (howX + 0.008) * 1000, (howY + 0.070) * 1000);
    ctx.fillStyle = "#b91c1c";
    ctx.font = "900 13px 'Noto Sans JP', sans-serif";
    ctx.fillText("最高50倍JP!", (howX + 0.008) * 1000, (howY + 0.087) * 1000);
    ctx.restore();

    // 3 Button Columns aligned to exact CABINET_BUTTON_LOCAL_OFFSETS (lx = -0.04, +0.07, +0.18)
    // Button collar occupies my ~ 0.0516..0.1086; medallions sit cleanly behind at my=0.0295,
    // and red "グー / チョキ / パー" pills sit cleanly IN FRONT on the bullnose lip at my=0.1275!
    const buttonCols: readonly { hand: Hand; mx: number }[] = [
      { hand: "rock", mx: 0.25 - 0.04 }, // 0.21m (fracX = 0.42)
      { hand: "scissors", mx: 0.25 + 0.07 }, // 0.32m (fracX = 0.64)
      { hand: "paper", mx: 0.25 + 0.18 }, // 0.43m (fracX = 0.86)
    ];
    for (const col of buttonCols) {
      // Green circular hand medallion cleanly behind button collar
      ctx.save();
      ctx.translate(col.mx, 0.0295);
      ctx.beginPath();
      ctx.arc(0, 0, 0.0185, 0, Math.PI * 2);
      ctx.fillStyle = "#14532d";
      ctx.fill();
      ctx.lineWidth = 0.0022;
      ctx.strokeStyle = "#facc15";
      ctx.stroke();

      ctx.scale(0.00056, 0.00056);
      drawDeckHandIcon(ctx, 0, 0, col.hand);
      ctx.restore();

      // Red pill label cleanly unobstructed on the angled front-bullnose lip
      drawRoundedRectPath(ctx, col.mx - 0.036, 0.118, 0.072, 0.019, 0.004);
      ctx.fillStyle = "#dc2626";
      ctx.fill();
      ctx.lineWidth = 0.0014;
      ctx.strokeStyle = "#7f1d1d";
      ctx.stroke();

      ctx.save();
      ctx.scale(0.001, 0.001);
      ctx.fillStyle = "#fde047";
      ctx.font = "900 13px 'Noto Sans JP', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(HAND_JA_LABELS[col.hand], col.mx * 1000, 0.1275 * 1000);
      ctx.restore();
    }

    // Compact right coin instruction badge (matching reference right cabinet)
    drawRoundedRectPath(ctx, 0.465, howY, 0.02, howH, 0.003);
    ctx.fillStyle = "#fde047";
    ctx.fill();
    ctx.strokeStyle = "#92400e";
    ctx.lineWidth = 0.0016;
    ctx.stroke();

    ctx.restore();

    // ------------------------------------------------------------------
    // [BL: x 0..1024, y 512..1024] Lower Front Service Door Details
    // Exact mapping to 0.45m x 0.68m doorGeo centered at (0, 0.405)
    // ------------------------------------------------------------------
    const bx0 = padX;
    const by0 = QH + padY;
    const bw = QW - padX * 2; // 984 px
    const bh = QH - padY * 2; // 492 px
    const pxPerMeterDoorX = bw / DOOR_PANEL_WIDTH_METERS;
    const pxPerMeterDoorY = bh / DOOR_PANEL_HEIGHT_METERS;

    ctx.fillStyle = "#E5DFCE";
    ctx.fillRect(0, QH, QW, QH);

    // Recessed door seam frame (aspect-compensated)
    ctx.save();
    ctx.translate(bx0, by0);
    ctx.scale(pxPerMeterDoorX, pxPerMeterDoorY);

    ctx.strokeStyle = "#9ca3af";
    ctx.lineWidth = 0.0045;
    ctx.strokeRect(0.006, 0.006, DOOR_PANEL_WIDTH_METERS - 0.012, DOOR_PANEL_HEIGHT_METERS - 0.012);
    ctx.strokeStyle = "#4b5563";
    ctx.lineWidth = 0.002;
    ctx.strokeRect(0.01, 0.01, DOOR_PANEL_WIDTH_METERS - 0.02, DOOR_PANEL_HEIGHT_METERS - 0.02);

    // Subtle grime / hand patina around lower-left payout chute area (-0.11, 0.19)
    const chuteMx = -0.11 + 0.225;
    const chuteMy = 0.745 - 0.19;
    const patina = ctx.createRadialGradient(
      chuteMx,
      chuteMy,
      0.015,
      chuteMx,
      chuteMy,
      0.145,
    );
    patina.addColorStop(0, "rgba(104, 72, 38, 0.36)");
    patina.addColorStop(0.6, "rgba(120, 88, 52, 0.14)");
    patina.addColorStop(1, "rgba(229, 223, 206, 0)");
    ctx.fillStyle = patina;
    ctx.fillRect(0.014, 0.38, 0.22, 0.28);

    // Single & twin coin mech red label strips (exact 1:1 aspect text!)
    ctx.save();
    ctx.scale(0.001, 0.001);
    const [singleLblMx, singleLblMy] = [(-0.11 + 0.225) * 1000, (0.745 - 0.675) * 1000];
    drawRoundedRectPath(ctx, singleLblMx - 42, singleLblMy - 13, 84, 26, 4);
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 15px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("10円玉", singleLblMx, singleLblMy);

    const [twinLblMx, twinLblMy] = [(0.08 + 0.225) * 1000, (0.745 - 0.675) * 1000];
    drawRoundedRectPath(ctx, twinLblMx - 68, twinLblMy - 13, 136, 26, 4);
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText("専用メダル", twinLblMx, twinLblMy);
    ctx.restore();

    // Defect 1 Fix: Perforated speaker grille strictly concentric inside 3D spkRing (r = 0.070m)
    // Painted backing radius = 0.067m (<= 0.068m), dots radius = 0.003m strictly inside r <= 0.058m!
    const spkMx = 0.1 + 0.225;
    const spkMy = 0.745 - 0.34;
    const spkBackingR = 0.067;
    ctx.beginPath();
    ctx.arc(spkMx, spkMy, spkBackingR, 0, Math.PI * 2);
    ctx.fillStyle = "#cbd5e1";
    ctx.fill();
    ctx.lineWidth = 0.002;
    ctx.strokeStyle = "#64748b";
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    const holeMaxCenterR = 0.055;
    const holeStep = 0.0115;
    const holeR = 0.0031;
    for (let gy = -holeMaxCenterR; gy <= holeMaxCenterR + 1e-6; gy += holeStep) {
      for (let gx = -holeMaxCenterR; gx <= holeMaxCenterR + 1e-6; gx += holeStep) {
        if (gx * gx + gy * gy <= holeMaxCenterR * holeMaxCenterR) {
          ctx.beginPath();
          ctx.arc(spkMx + gx, spkMy + gy, holeR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    // ------------------------------------------------------------------
    // [BR: x 1024..2048, y 512..1024] Right-Side Decals (1:1 pixel aspect!)
    // - Seal (0.11m x 0.11m): u in [0.52, 0.68], v in [0.16, 0.48] -> 327.68 x 327.68 px!
    // - Plates (0.14m x 0.22m): u in [0.72, 0.86], v in [0.04, 0.48] -> 286.72 x 450.56 px!
    // ------------------------------------------------------------------
    ctx.fillStyle = "#E8E2D2";
    ctx.fillRect(QW, QH, QW, QH);

    // Upper-rear teal circular inspection seal (exact center of u:[0.52,0.68], v:[0.16,0.48])
    const sealX0 = 0.52 * W;
    const sealY0 = (1 - 0.48) * H;
    const sealPxW = (0.68 - 0.52) * W; // 327.68 px
    const sealPxH = (0.48 - 0.16) * H; // 327.68 px
    const sealCx = sealX0 + sealPxW * 0.5;
    const sealCy = sealY0 + sealPxH * 0.5;

    ctx.save();
    ctx.translate(sealCx, sealCy);
    ctx.scale(sealPxW / 0.11, sealPxH / 0.11); // exact 1:1 meters (1m = ~2979 px)
    ctx.beginPath();
    ctx.arc(0, 0, 0.042, 0, Math.PI * 2);
    ctx.fillStyle = "#0d9488";
    ctx.fill();
    ctx.lineWidth = 0.0035;
    ctx.strokeStyle = "#f0fdfa";
    ctx.stroke();

    ctx.scale(0.001, 0.001);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 19px 'Noto Sans JP', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("検査済", 0, -9);
    ctx.font = "700 15px sans-serif";
    ctx.fillText("PASS", 0, 14);
    ctx.restore();

    // Lower-rear serial & rating plates (u:[0.72,0.86], v:[0.04,0.48] -> 0.14m x 0.22m)
    const platesX0 = 0.72 * W;
    const platesY0 = (1 - 0.48) * H;
    const platesPxW = (0.86 - 0.72) * W; // 286.72 px
    const platesPxH = (0.48 - 0.04) * H; // 450.56 px

    ctx.save();
    ctx.translate(platesX0, platesY0);
    ctx.scale(platesPxW / 0.14, platesPxH / 0.22); // 1 unit = 1 meter (~2048 px/m)

    drawRoundedRectPath(ctx, 0.006, 0.012, 0.128, 0.088, 0.005);
    ctx.fillStyle = "#cbd5e1";
    ctx.fill();
    ctx.lineWidth = 0.0025;
    ctx.strokeStyle = "#334155";
    ctx.stroke();

    drawRoundedRectPath(ctx, 0.006, 0.116, 0.128, 0.072, 0.005);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = "#475569";
    ctx.stroke();

    ctx.scale(0.001, 0.001);
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 14px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("MODEL: JM-FP", 16, 42);
    ctx.fillText("AC 100V 50W", 16, 70);

    ctx.fillStyle = "#1e293b";
    ctx.font = "700 13px monospace";
    ctx.fillText("NO. 910428-JP", 16, 152);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createOutcomeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 0.92)");
    grad.addColorStop(0.35, "rgba(255, 255, 255, 0.56)");
    grad.addColorStop(0.68, "rgba(255, 255, 255, 0.18)");
    grad.addColorStop(0.94, "rgba(255, 255, 255, 0)");
    grad.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createFeverHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  if (ctx) {
    const half = size / 2;
    // Hollow perimeter golden aura so faceplate artwork & LED hand stay crisp inside
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, "rgba(253, 224, 71, 0)");
    grad.addColorStop(0.42, "rgba(253, 224, 71, 0.04)");
    grad.addColorStop(0.62, "rgba(253, 224, 71, 0.58)");
    grad.addColorStop(0.82, "rgba(249, 115, 22, 0.28)");
    grad.addColorStop(1.0, "rgba(249, 115, 22, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export interface CabinetTextureBundle {
  faceplateTexture: THREE.CanvasTexture;
  bodyAtlasTexture: THREE.CanvasTexture;
  feverHaloTexture: THREE.CanvasTexture;
  outcomeGlowTexture: THREE.CanvasTexture;
}

let cachedCabinetTextures: CabinetTextureBundle | null = null;
let cabinetTextureRefCount = 0;

export function acquireCabinetTextures(): CabinetTextureBundle {
  if (!cachedCabinetTextures) {
    cachedCabinetTextures = {
      faceplateTexture: createFaceplateTexture(),
      bodyAtlasTexture: createBodyAtlasTexture(),
      feverHaloTexture: createFeverHaloTexture(),
      outcomeGlowTexture: createOutcomeGlowTexture(),
    };
  }
  cabinetTextureRefCount += 1;
  return cachedCabinetTextures;
}

export function releaseCabinetTextures(): void {
  if (cabinetTextureRefCount <= 0) {
    cabinetTextureRefCount = 0;
    return;
  }
  cabinetTextureRefCount -= 1;
  if (cabinetTextureRefCount === 0 && cachedCabinetTextures) {
    cachedCabinetTextures.faceplateTexture.dispose();
    cachedCabinetTextures.bodyAtlasTexture.dispose();
    cachedCabinetTextures.feverHaloTexture.dispose();
    cachedCabinetTextures.outcomeGlowTexture.dispose();
    cachedCabinetTextures = null;
  }
}

export function getCabinetTextureRefCount(): number {
  return cabinetTextureRefCount;
}

export function formatHintLcdText(
  machine: Pick<MachineState, "sensorLevel" | "autoSensorSync" | "nextHint">,
): string {
  if (machine.sensorLevel <= 0) {
    return "";
  }
  const syncSuffix = machine.autoSensorSync ? " [AI連動]" : "";
  const hint = machine.nextHint;
  if (!hint) {
    return `解析待機中...${syncSuffix}`;
  }
  const handLabel = HAND_JA_LABELS[hint.hand];
  if (hint.mode === "exclude") {
    return `解析: ${handLabel}以外 (${hint.accuracyPercent}%)${syncSuffix}`;
  }
  return `予測: ${handLabel} (${hint.accuracyPercent}%)${syncSuffix}`;
}

export function getHintCellUvRect(slotIndex: number): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
} {
  const idx = Math.max(0, Math.min(HINT_LCD_MAX_SLOTS - 1, Math.floor(slotIndex)));
  const col = idx % HINT_LCD_COLS;
  const row = Math.floor(idx / HINT_LCD_COLS);
  const insetU = 2 / HINT_LCD_ATLAS_WIDTH;
  const insetV = 2 / HINT_LCD_ATLAS_HEIGHT;

  const uMin = col / HINT_LCD_COLS + insetU;
  const uMax = (col + 1) / HINT_LCD_COLS - insetU;
  // CanvasTexture flipY = true: row 0 (top of canvas) corresponds to v near 1.0
  const vMax = 1 - row / HINT_LCD_ROWS - insetV;
  const vMin = 1 - (row + 1) / HINT_LCD_ROWS + insetV;

  return { uMin, uMax, vMin, vMax };
}

export class HintLcdAtlasCanvas {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D | null;
  public readonly texture: THREE.CanvasTexture;

  private readonly lastSignatures: string[] = Array.from(
    { length: HINT_LCD_MAX_SLOTS },
    () => "",
  );
  private disposed = false;
  private redrawCount = 0;

  constructor() {
    const { canvas, ctx } = createCanvas2D(
      HINT_LCD_ATLAS_WIDTH,
      HINT_LCD_ATLAS_HEIGHT,
    );
    this.canvas = canvas;
    this.ctx = ctx;

    if (ctx) {
      ctx.fillStyle = "#03120b";
      ctx.fillRect(0, 0, HINT_LCD_ATLAS_WIDTH, HINT_LCD_ATLAS_HEIGHT);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    this.texture = texture;
  }

  public updateMachines(
    machines: readonly MachineState[],
    maxSlots: number = HINT_LCD_MAX_SLOTS,
  ): boolean {
    if (this.disposed) return false;
    const safeLimit = Number.isFinite(maxSlots)
      ? Math.max(0, Math.min(HINT_LCD_MAX_SLOTS, Math.floor(maxSlots)))
      : HINT_LCD_MAX_SLOTS;
    let dirty = false;

    for (let slotIndex = 0; slotIndex < HINT_LCD_MAX_SLOTS; slotIndex++) {
      const machine = slotIndex < safeLimit ? machines[slotIndex] : undefined;
      const signature = machine
        ? [
            machine.id,
            machine.sensorLevel,
            machine.autoSensorSync ? 1 : 0,
            machine.nextHint?.mode ?? "none",
            machine.nextHint?.hand ?? "none",
            machine.nextHint?.accuracyPercent ?? 0,
          ].join("|")
        : "empty";

      if (signature === this.lastSignatures[slotIndex]) {
        continue;
      }

      this.lastSignatures[slotIndex] = signature;
      this.drawCell(slotIndex, machine);
      this.redrawCount += 1;
      dirty = true;
    }

    if (dirty) {
      this.texture.needsUpdate = true;
    }
    return dirty;
  }

  public getRedrawCount(): number {
    return this.redrawCount;
  }

  private drawCell(slotIndex: number, machine: MachineState | undefined): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const col = slotIndex % HINT_LCD_COLS;
    const row = Math.floor(slotIndex / HINT_LCD_COLS);
    const x0 = col * HINT_LCD_CELL_WIDTH;
    const y0 = row * HINT_LCD_CELL_HEIGHT;
    const w = HINT_LCD_CELL_WIDTH;
    const h = HINT_LCD_CELL_HEIGHT;

    if (!machine || machine.sensorLevel <= 0) {
      ctx.fillStyle = "#020617";
      ctx.fillRect(x0, y0, w, h);
      return;
    }

    // Dark emerald/cyan LCD backdrop
    ctx.fillStyle = machine.autoSensorSync ? "#041c24" : "#031a12";
    ctx.fillRect(x0, y0, w, h);

    ctx.strokeStyle = machine.autoSensorSync ? "#22d3ee" : "#10b981";
    ctx.lineWidth = 4;
    ctx.strokeRect(x0 + 4, y0 + 4, w - 8, h - 8);

    // Header badge
    ctx.fillStyle = machine.autoSensorSync ? "#0e7490" : "#065f46";
    ctx.fillRect(x0 + 8, y0 + 8, w - 16, 30);
    ctx.fillStyle = "#ecfeff";
    ctx.font = "900 16px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `#${machine.id} SENSOR Lv${machine.sensorLevel}`,
      x0 + 16,
      y0 + 23,
    );

    if (machine.autoSensorSync) {
      ctx.fillStyle = "#22d3ee";
      ctx.fillRect(x0 + w - 74, y0 + 11, 60, 24);
      ctx.fillStyle = "#042f2e";
      ctx.font = "900 13px 'Noto Sans JP', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("AI連動", x0 + w - 44, y0 + 23);
    }

    const hint = machine.nextHint;
    ctx.textAlign = "left";
    if (!hint) {
      ctx.fillStyle = "#6ee7b7";
      ctx.font = "700 22px 'Noto Sans JP', sans-serif";
      ctx.fillText("解析待機中...", x0 + 16, y0 + 78);
      return;
    }

    const handLabel = HAND_JA_LABELS[hint.hand];
    const primaryLine =
      hint.mode === "exclude" ? `解析: ${handLabel}以外` : `予測: ${handLabel}`;

    ctx.fillStyle = hint.mode === "exclude" ? "#fde047" : "#34d399";
    ctx.font = "900 26px 'Noto Sans JP', sans-serif";
    ctx.fillText(primaryLine, x0 + 16, y0 + 68);

    ctx.fillStyle = "#a7f3d0";
    ctx.font = "700 18px monospace";
    ctx.fillText(`信頼度 ${hint.accuracyPercent}%`, x0 + 16, y0 + 104);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.texture.dispose();
  }
}
