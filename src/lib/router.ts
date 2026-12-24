import { useSyncExternalStore } from "react";

/** Just enough routing for a handful of screens; the host serves index.html for all. */
export type Route =
  | { name: "home" }
  | { name: "setup"; mode: "computer" | "friends" }
  | { name: "play" }
  | { name: "online"; code: string | null };

export const parsePath = (path: string): Route => {
  const invite = /^\/r\/([a-z0-9-]{2,16})\/?$/i.exec(path);
  if (invite) return { name: "online", code: invite[1].toUpperCase() };
  if (path.startsWith("/online")) return { name: "online", code: null };
  if (path.startsWith("/new/computer")) return { name: "setup", mode: "computer" };
  if (path.startsWith("/new/friends")) return { name: "setup", mode: "friends" };
  if (path.startsWith("/play")) return { name: "play" };
  return { name: "home" };
};

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
};

export const navigate = (path: string, replace = false): void => {
  if (path === window.location.pathname) return;
  // Keep the query so development mocks survive navigation.
  const url = path + window.location.search;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  listeners.forEach((listener) => listener());
};

export const usePath = (): string => useSyncExternalStore(subscribe, () => window.location.pathname);
