import { useEffect } from "react";
import { FpsHud } from "./components/FpsHud";
import { StoryModals } from "./components/StoryModals";
import { TerminalModal } from "./components/TerminalModal";
import { retroAudio } from "./game/audio";
import { CasinoCanvas } from "./scene/CasinoCanvas";
import { cleanupStoreTimers, useGameStore } from "./state/useGameStore";

export default function App() {
  useEffect(() => {
    retroAudio.muted = useGameStore.getState().game.muted;

    let lastTime = performance.now();
    const tickId = setInterval(() => {
      const now = performance.now();
      const delta = Math.min(now - lastTime, 1000);
      lastTime = now;
      useGameStore.getState().tick(delta);
    }, 100);

    const saveId = setInterval(() => {
      useGameStore.getState().saveNow();
    }, 3000);

    const handleBeforeUnload = () => {
      useGameStore.getState().saveNow();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      clearInterval(tickId);
      clearInterval(saveId);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      useGameStore.getState().saveNow();
      cleanupStoreTimers();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const state = useGameStore.getState();
      if (state.uiMode === "terminal") {
        state.closeTerminal();
      } else if (state.activeModal === "reset_confirm") {
        state.dismissModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 text-slate-100">
      <CasinoCanvas />
      <FpsHud />
      <TerminalModal />
      <StoryModals />
    </div>
  );
}
