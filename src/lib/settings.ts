import { create } from "zustand";
import { load, save } from "./storage";

const KEY = "fivestone.settings";

interface Settings {
  sound: boolean;
  toggleSound: () => void;
}

export const useSettings = create<Settings>((set, get) => ({
  sound: load<{ sound?: boolean }>(KEY, {}).sound ?? true,
  toggleSound: () => {
    const sound = !get().sound;
    save(KEY, { sound });
    set({ sound });
  },
}));

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
