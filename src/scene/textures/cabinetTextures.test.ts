// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROULETTE_WEDGES } from "../../game/constants";
import { createMachine } from "../../game/engine";
import {
  acquireCabinetTextures,
  BODY_ATLAS_CANVAS_HEIGHT,
  BODY_ATLAS_CANVAS_WIDTH,
  FACEPLATE_ROULETTE_CENTER_LOCAL,
  FACEPLATE_ROULETTE_CENTER_PX,
  faceplatePxToLocal,
  formatHintLcdText,
  getCabinetTextureRefCount,
  getHintCellUvRect,
  getRouletteWedgeAngles,
  HintLcdAtlasCanvas,
  releaseCabinetTextures,
} from "./cabinetTextures";

interface RecordedArcCall {
  r: number;
  scaleX: number;
  scaleY: number;
}

interface RecordedCanvasOp {
  texts: string[];
  fillRects: Array<[number, number, number, number]>;
  clearRects: Array<[number, number, number, number]>;
  arcs: RecordedArcCall[];
}

function installCanvas2DMock(): {
  ops: RecordedCanvasOp[];
  restore: () => void;
} {
  const ops: RecordedCanvasOp[] = [];
  const origGetContext = HTMLCanvasElement.prototype.getContext;

  HTMLCanvasElement.prototype.getContext = function mockGetContext(
    this: HTMLCanvasElement,
    contextId: string,
  ): RenderingContext | null {
    if (contextId !== "2d") {
      return origGetContext.call(this, contextId as never);
    }
    const record: RecordedCanvasOp = {
      texts: [],
      fillRects: [],
      clearRects: [],
      arcs: [],
    };
    ops.push(record);
    const scaleStack: Array<[number, number]> = [[1, 1]];
    const gradientStub = {
      addColorStop: () => {},
    };
    const ctxStub = {
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      lineJoin: "miter",
      font: "12px sans-serif",
      textAlign: "left",
      textBaseline: "alphabetic",
      save: () => {
        const top = scaleStack[scaleStack.length - 1] ?? [1, 1];
        scaleStack.push([top[0], top[1]]);
      },
      restore: () => {
        if (scaleStack.length > 1) scaleStack.pop();
      },
      translate: () => {},
      rotate: () => {},
      scale: (sx: number, sy: number) => {
        const top = scaleStack[scaleStack.length - 1];
        if (top) {
          top[0] *= sx;
          top[1] *= sy;
        }
      },
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: (_x: number, _y: number, r: number) => {
        const top = scaleStack[scaleStack.length - 1] ?? [1, 1];
        record.arcs.push({ r, scaleX: top[0], scaleY: top[1] });
      },
      rect: () => {},
      clip: () => {},
      fill: () => {},
      stroke: () => {},
      clearRect: (x: number, y: number, w: number, h: number) => {
        record.clearRects.push([x, y, w, h]);
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        record.fillRects.push([x, y, w, h]);
      },
      strokeRect: () => {},
      fillText: (text: string) => {
        record.texts.push(String(text));
      },
      strokeText: (text: string) => {
        record.texts.push(String(text));
      },
      createLinearGradient: () => gradientStub,
      createRadialGradient: () => gradientStub,
    };
    return ctxStub as unknown as CanvasRenderingContext2D;
  } as typeof HTMLCanvasElement.prototype.getContext;

  return {
    ops,
    restore: () => {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    },
  };
}

describe("src/scene/textures/cabinetTextures.ts", () => {
  let canvasMock: { ops: RecordedCanvasOp[]; restore: () => void } | null = null;

  beforeEach(() => {
    while (getCabinetTextureRefCount() > 0) {
      releaseCabinetTextures();
    }
    canvasMock = installCanvas2DMock();
  });

  afterEach(() => {
    while (getCabinetTextureRefCount() > 0) {
      releaseCabinetTextures();
    }
    canvasMock?.restore();
    canvasMock = null;
    vi.restoreAllMocks();
  });

  it("creates faceplate, 2048x1024 body atlas, halo, and radial outcome glow textures with SRGBColorSpace and aspect-compensated geometry", () => {
    const bundle = acquireCabinetTextures();

    expect(bundle.faceplateTexture.image.width).toBe(1024);
    expect(bundle.faceplateTexture.image.height).toBe(1024);
    expect(bundle.faceplateTexture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(bundle.faceplateTexture.generateMipmaps).toBe(true);
    expect(bundle.faceplateTexture.minFilter).toBe(
      THREE.LinearMipmapLinearFilter,
    );

    expect(bundle.bodyAtlasTexture.image.width).toBe(BODY_ATLAS_CANVAS_WIDTH);
    expect(bundle.bodyAtlasTexture.image.height).toBe(BODY_ATLAS_CANVAS_HEIGHT);
    expect(bundle.bodyAtlasTexture.image.width).toBe(2048);
    expect(bundle.bodyAtlasTexture.image.height).toBe(1024);
    expect(bundle.bodyAtlasTexture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(bundle.bodyAtlasTexture.generateMipmaps).toBe(true);

    expect(bundle.feverHaloTexture.image.width).toBe(128);
    expect(bundle.feverHaloTexture.image.height).toBe(128);
    expect(bundle.feverHaloTexture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(bundle.feverHaloTexture.generateMipmaps).toBe(false);
    expect(bundle.feverHaloTexture.minFilter).toBe(THREE.LinearFilter);

    expect(bundle.outcomeGlowTexture.image.width).toBe(128);
    expect(bundle.outcomeGlowTexture.image.height).toBe(128);
    expect(bundle.outcomeGlowTexture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(bundle.outcomeGlowTexture.generateMipmaps).toBe(false);
    expect(bundle.outcomeGlowTexture.minFilter).toBe(THREE.LinearFilter);

    const allDrawnText = canvasMock!.ops.flatMap((op) => op.texts);
    expect(allDrawnText).toContain("ジャンケンマン");
    expect(allDrawnText).toContain("フィーバー");
    expect(allDrawnText).toContain("JP");
    expect(allDrawnText).toContain("か");
    expect(allDrawnText).toContain("ち");
    expect(allDrawnText).toContain("ま");
    expect(allDrawnText).toContain("け");
    expect(allDrawnText).toContain("あ");
    expect(allDrawnText).toContain("い");
    expect(allDrawnText).toContain("こ");
    expect(allDrawnText).toContain("© 闇金逆襲");
    for (const wedgeValue of ROULETTE_WEDGES) {
      expect(allDrawnText).toContain(String(wedgeValue));
    }

    expect(allDrawnText).toContain("あそびかた");
    expect(allDrawnText).toContain("1.コイン投入");
    expect(allDrawnText).toContain("グー");
    expect(allDrawnText).toContain("チョキ");
    expect(allDrawnText).toContain("パー");
    expect(allDrawnText).toContain("検査済");

    // Verify aspect-compensated speaker backing (0.067m <= 0.068m) & dots (0.0031m) in bodyAtlasTexture (ops[1])
    const bodyOp = canvasMock!.ops[1];
    expect(bodyOp).toBeDefined();
    const spkBacking = bodyOp.arcs.find((a) => Math.abs(a.r - 0.067) < 1e-6);
    expect(spkBacking).toBeDefined();
    // [BL] quadrant is 984 x 492 px mapping 0.45m x 0.68m -> scaleX = 984/0.45, scaleY = 492/0.68
    expect(spkBacking!.scaleX).toBeCloseTo(984 / 0.45, 2);
    expect(spkBacking!.scaleY).toBeCloseTo(492 / 0.68, 2);
    // Converting back to 3D meters confirms exact circle (width === height === 0.067m <= 0.068m)
    const rxMeters = (spkBacking!.r * spkBacking!.scaleX) / (984 / 0.45);
    const ryMeters = (spkBacking!.r * spkBacking!.scaleY) / (492 / 0.68);
    expect(rxMeters).toBeCloseTo(0.067, 5);
    expect(ryMeters).toBeCloseTo(0.067, 5);
    expect(ryMeters).toBeLessThanOrEqual(0.068);

    // Verify 検査済 seal (r=0.042m) uses 1:1 square pixel-per-meter scaling (~2978.9 px/m)
    const sealArc = bodyOp.arcs.find((a) => Math.abs(a.r - 0.042) < 1e-6);
    expect(sealArc).toBeDefined();
    expect(sealArc!.scaleX).toBeCloseTo(sealArc!.scaleY, 2);
  });

  it("ref-counts static textures safely across React StrictMode double-mount and disposes cleanly on last release", () => {
    const first = acquireCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(1);

    const disposeFace = vi.spyOn(first.faceplateTexture, "dispose");
    const disposeBody = vi.spyOn(first.bodyAtlasTexture, "dispose");
    const disposeHalo = vi.spyOn(first.feverHaloTexture, "dispose");
    const disposeGlow = vi.spyOn(first.outcomeGlowTexture, "dispose");

    const second = acquireCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(2);
    expect(second.faceplateTexture).toBe(first.faceplateTexture);
    expect(second.bodyAtlasTexture).toBe(first.bodyAtlasTexture);
    expect(second.feverHaloTexture).toBe(first.feverHaloTexture);
    expect(second.outcomeGlowTexture).toBe(first.outcomeGlowTexture);

    releaseCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(1);
    expect(disposeFace).not.toHaveBeenCalled();
    expect(disposeBody).not.toHaveBeenCalled();
    expect(disposeHalo).not.toHaveBeenCalled();
    expect(disposeGlow).not.toHaveBeenCalled();

    releaseCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(0);
    expect(disposeFace).toHaveBeenCalledTimes(1);
    expect(disposeBody).toHaveBeenCalledTimes(1);
    expect(disposeHalo).toHaveBeenCalledTimes(1);
    expect(disposeGlow).toHaveBeenCalledTimes(1);

    // Extra release is a safe no-op
    releaseCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(0);

    // Subsequent acquire recreates fresh textures
    const third = acquireCabinetTextures();
    expect(getCabinetTextureRefCount()).toBe(1);
    expect(third.faceplateTexture).not.toBe(first.faceplateTexture);
    expect(third.outcomeGlowTexture).not.toBe(first.outcomeGlowTexture);
  });

  it("maps faceplate pixels and clockwise 12-wedge roulette angles identically between Canvas 2D and Three.js", () => {
    const center = faceplatePxToLocal(
      FACEPLATE_ROULETTE_CENTER_PX.x,
      FACEPLATE_ROULETTE_CENTER_PX.y,
    );
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.y).toBeCloseTo(FACEPLATE_ROULETTE_CENTER_LOCAL.y, 6);

    const w0 = getRouletteWedgeAngles(0);
    expect(w0.canvasCenterRad).toBeCloseTo(-Math.PI / 2, 6);
    expect(w0.threeRotZRad).toBeCloseTo(Math.PI / 2, 6);

    const w3 = getRouletteWedgeAngles(3);
    expect(w3.canvasCenterRad).toBeCloseTo(0, 6);
    expect(w3.threeRotZRad).toBeCloseTo(0, 6);

    const w6 = getRouletteWedgeAngles(6);
    expect(w6.canvasCenterRad).toBeCloseTo(Math.PI / 2, 6);
    expect(w6.threeRotZRad).toBeCloseTo(-Math.PI / 2, 6);

    const w9 = getRouletteWedgeAngles(9);
    expect(w9.canvasCenterRad).toBeCloseTo(Math.PI, 6);
    expect(w9.threeRotZRad).toBeCloseTo(-Math.PI, 6);
  });

  it("configures HintLcdAtlasCanvas with SRGBColorSpace, LinearFilter, dirty-only redraws, and clean disposal", () => {
    const atlas = new HintLcdAtlasCanvas();
    expect(atlas.canvas.width).toBe(512);
    expect(atlas.canvas.height).toBe(640);
    expect(atlas.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(atlas.texture.generateMipmaps).toBe(false);
    expect(atlas.texture.minFilter).toBe(THREE.LinearFilter);

    const m1 = createMachine(1, () => 0.1);
    m1.sensorLevel = 1;
    m1.nextHint = { mode: "exclude", hand: "rock", accuracyPercent: 65 };

    const m2 = createMachine(2, () => 0.2);
    m2.sensorLevel = 4;
    m2.autoSensorSync = true;
    m2.nextHint = { mode: "predict", hand: "paper", accuracyPercent: 100 };

    expect(formatHintLcdText(createMachine(3, () => 0.5))).toBe("");
    expect(formatHintLcdText(m1)).toBe("解析: グー以外 (65%)");
    expect(formatHintLcdText(m2)).toBe("予測: パー (100%) [AI連動]");

    const changed1 = atlas.updateMachines([m1, m2]);
    expect(changed1).toBe(true);
    const initialRedraws = atlas.getRedrawCount();
    expect(initialRedraws).toBe(10); // initial empty -> state across 10 cells

    // Identical state triggers 0 cell redraws and returns false
    const changed2 = atlas.updateMachines([m1, m2]);
    expect(changed2).toBe(false);
    expect(atlas.getRedrawCount()).toBe(initialRedraws);

    // Mutating only machine 2 triggers ONLY 1 cell redraw
    const m2Next = {
      ...m2,
      nextHint: { mode: "predict" as const, hand: "scissors" as const, accuracyPercent: 100 },
    };
    const changed3 = atlas.updateMachines([m1, m2Next]);
    expect(changed3).toBe(true);
    expect(atlas.getRedrawCount()).toBe(initialRedraws + 1);

    // Check 2x5 UV grid bounds and flipY ordering
    for (let i = 0; i < 10; i++) {
      const uv = getHintCellUvRect(i);
      expect(uv.uMin).toBeGreaterThan(0);
      expect(uv.uMax).toBeLessThan(1);
      expect(uv.vMin).toBeGreaterThan(0);
      expect(uv.vMax).toBeLessThan(1);
      expect(uv.uMin).toBeLessThan(uv.uMax);
      expect(uv.vMin).toBeLessThan(uv.vMax);
    }
    expect(getHintCellUvRect(0).vMin).toBeGreaterThan(getHintCellUvRect(8).vMax);

    // Respect maxSlots limit on resize
    const changed4 = atlas.updateMachines([m1, m2Next], 1);
    expect(changed4).toBe(true);
    expect(atlas.getRedrawCount()).toBe(initialRedraws + 2);

    const disposeSpy = vi.spyOn(atlas.texture, "dispose");
    atlas.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(atlas.updateMachines([m1, m2])).toBe(false);
  });
});
