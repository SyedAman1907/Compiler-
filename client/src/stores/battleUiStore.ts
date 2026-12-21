import { create } from "zustand";

interface BattleUiState {
  isProtectedBattleActive: boolean;
  setProtectedBattleActive: (active: boolean) => void;
}

export const useBattleUiStore = create<BattleUiState>((set) => ({
  isProtectedBattleActive: false,
  setProtectedBattleActive: (active) => set({ isProtectedBattleActive: active }),
}));
