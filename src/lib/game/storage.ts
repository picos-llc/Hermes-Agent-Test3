import { createInitialGameState } from "./engine";
import type { GameState } from "./types";

const STORAGE_KEY = "jankenman_yakuza_revenge_save_v1";

export function saveGameState(state: GameState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // localStorage quota exceeded or unavailable
  }
}

export function loadGameState(): GameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialGameState();
    const parsed = JSON.parse(raw) as Partial<GameState>;
    if (
      typeof parsed.cash !== "number" ||
      typeof parsed.debt !== "number" ||
      typeof parsed.yakuzaFunds !== "number" ||
      !Array.isArray(parsed.machines) ||
      parsed.machines.length === 0
    ) {
      return createInitialGameState();
    }
    return {
      ...createInitialGameState(),
      ...parsed,
    };
  } catch {
    return createInitialGameState();
  }
}

export function clearGameState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
