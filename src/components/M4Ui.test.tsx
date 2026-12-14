// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInitialGameState, createMachine } from "../game/engine";
import { gameAnimationBus, useGameStore } from "../state/useGameStore";
import { FpsHud } from "./FpsHud";
import { StoryModals } from "./StoryModals";
import { TerminalModal } from "./TerminalModal";

function renderComponent(el: React.ReactElement): {
  container: HTMLDivElement;
  unmount: () => void;
} {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root: Root;
  act(() => {
    root = createRoot(container);
    root.render(el);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("M4 UI Components (FpsHud, TerminalModal, StoryModals)", () => {
  beforeEach(() => {
    const fresh = createInitialGameState(() => 0.5);
    fresh.storySeen = true;
    gameAnimationBus.livePlayerPose = { ...fresh.playerPose };
    useGameStore.setState({
      game: fresh,
      uiMode: "playing",
      activeModal: "none",
      targetedEntity: null,
      isPointerLocked: false,
      toast: null,
      floatingPopups: [],
      collectionAlertActive: false,
      spinningMachineIds: {},
    });
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders FpsHud economy bars, strict FEVER gauge contract, sensor hints, vignette, and toast", () => {
    const feverRegex = /MAX\s*FEVER|FEVER(?!\s*ゲージ)(?!\s*[:：]?\s*0%)/;
    const view = renderComponent(createElement(FpsHud));
    try {
      let text = view.container.textContent ?? "";
      expect(text).toContain("10円");
      expect(text).toContain("1,000万円");
      expect(text).toContain("100億円");
      expect(text).toContain("センサー未搭載");
      expect(text).toContain("FEVERゲージ: 0%");
      expect(feverRegex.test(text)).toBe(false);

      // Charge FEVER gauge to 80% while inactive: must still NOT trigger active FEVER regex
      act(() => {
        useGameStore.setState((s) => {
          const m = {
            ...s.game.machines[0],
            sensorLevel: 4,
            nextHint: {
              mode: "predict" as const,
              hand: "scissors" as const,
              accuracyPercent: 100,
            },
            feverGauge: 80,
            feverRemainingMs: 0,
          };
          return {
            game: { ...s.game, machines: [m] },
            collectionAlertActive: true,
            toast: {
              id: 1,
              title: "闇金が取り立てに来た！ -10万円",
              detail: "残り借金: 990万円",
              tone: "danger",
            },
          };
        });
      });

      text = view.container.textContent ?? "";
      expect(text).toContain("完全先読み (100%): チョキ");
      expect(text).toContain("FEVERゲージ: 80%");
      expect(feverRegex.test(text)).toBe(false);
      expect(view.container.querySelector("[role='status']")?.textContent).toContain(
        "闇金が取り立てに来た！",
      );
      expect(view.container.innerHTML).toContain("border-red-600");

      // Activate FEVER mode
      act(() => {
        useGameStore.setState((s) => ({
          game: {
            ...s.game,
            machines: [{ ...s.game.machines[0], feverGauge: 0, feverRemainingMs: 9500 }],
          },
        }));
      });
      text = view.container.textContent ?? "";
      expect(feverRegex.test(text)).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it("enforces 25% progressive unlock, machine switching, 12-wedge preview, and purchases in TerminalModal", () => {
    act(() => {
      useGameStore.setState({ uiMode: "terminal", activeModal: "none" });
    });

    const view = renderComponent(createElement(TerminalModal));
    try {
      // At peakCash=10, only rouletteLevel (cost 25) is unlocked; 80/120/5000 remain hidden
      let text = view.container.textContent ?? "";
      expect(text).toContain("ルーレット盤面");
      expect(text).toContain("12マス固定 [50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2]");
      expect(text).not.toContain("投入硬貨");
      expect(text).not.toContain("投入枚数");
      expect(text).not.toContain("2号機を増設");

      // Raise cash/peakCash to 10_000_000 -> upgrades, chips, global hack, and expansion reveal
      act(() => {
        useGameStore.setState((s) => ({
          game: {
            ...s.game,
            cash: 25_000_000,
            peakCash: 25_000_000,
          },
        }));
      });

      text = view.container.textContent ?? "";
      expect(text).toContain("投入硬貨");
      expect(text).toContain("投入枚数");
      expect(text).toContain("オート連打アーム");
      expect(text).toContain("連勝コンボ");
      expect(text).toContain("基盤解析センサー");
      expect(text).toContain("AIオート連動");
      expect(text).toContain("ルーレットスキップ");
      expect(text).toContain("ラッキー自動キャッチ（全店）");
      expect(text).toContain("2号機を増設");

      // Buy 2号機 and switch to it
      const buyM2Btn = Array.from(view.container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("2号機を増設"),
      );
      expect(buyM2Btn).toBeDefined();
      act(() => {
        buyM2Btn!.click();
      });
      expect(useGameStore.getState().game.machines).toHaveLength(2);
      expect(useGameStore.getState().game.selectedMachineId).toBe(2);

      // Close terminal
      const closeBtn = Array.from(view.container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("カジノに戻る"),
      );
      expect(closeBtn).toBeDefined();
      act(() => {
        closeBtn!.click();
      });
      expect(useGameStore.getState().uiMode).toBe("playing");
    } finally {
      view.unmount();
    }
  });

  it("renders StoryModals stages including ending summary stats and free-exploration dismiss", () => {
    act(() => {
      const m2 = createMachine(2, () => 0.5);
      useGameStore.setState((s) => ({
        uiMode: "modal",
        activeModal: "ending",
        game: {
          ...s.game,
          debt: 0,
          yakuzaFunds: 0,
          elapsedMs: 1_865_000,
          totalPickedUpYen: 1234,
          collectionCount: 18,
          luckyEventsClaimed: 7,
          endingSeen: true,
          machines: [s.game.machines[0], m2],
        },
      }));
    });

    const view = renderComponent(createElement(StoryModals));
    try {
      const text = view.container.textContent ?? "";
      expect(text).toContain("完全勝利！闇金会社 廃業！！");
      expect(text).toContain("31分05秒");
      expect(text).toContain("2台");
      expect(text).toContain("1,234円");
      expect(text).toContain("18回");
      expect(text).toContain("7個");

      const exploreBtn = Array.from(view.container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("このまま眺める"),
      );
      expect(exploreBtn).toBeDefined();
      act(() => {
        exploreBtn!.click();
      });
      expect(useGameStore.getState().uiMode).toBe("playing");
      expect(useGameStore.getState().activeModal).toBe("none");
    } finally {
      view.unmount();
    }
  });
});
