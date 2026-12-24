/** Set only when the site is hosted on a different origin than the Worker. */
const getApiBaseUrl = (): string =>
  (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

export const getApiUrl = (path: string): string => `${getApiBaseUrl()}${path}`;

export const getSocketUrl = (path: string): string => {
  const url = new URL(getApiUrl(path), window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
};
