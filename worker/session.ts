import { sanitizeName } from "../shared/protocol/messages";

/**
 * Guest sessions: a random id and a display name, signed so nobody can take
 * another player's seat. There are no accounts and nothing is stored.
 */
export interface SessionUser {
  id: string;
  username: string;
}

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromBase64Url = (value: string): Uint8Array =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
    char.charCodeAt(0)
  );

const importKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );

/** Null unless a usable secret is configured, so every caller fails closed. */
export const usableSecret = (secret: string | undefined): string | null =>
  secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;

export const createToken = async (
  user: SessionUser,
  secret: string,
  now: number
): Promise<{ token: string; expiresAt: number }> => {
  const expiresAt = now + SESSION_TTL_MS;
  const payload = toBase64Url(
    encoder.encode(JSON.stringify({ i: user.id, n: user.username, e: expiresAt }))
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importKey(secret),
    encoder.encode(`session.${payload}`)
  );
  return { token: `${payload}.${toBase64Url(new Uint8Array(signature))}`, expiresAt };
};

export const verifyToken = async (
  token: unknown,
  secret: string,
  now: number
): Promise<SessionUser | null> => {
  if (typeof token !== "string" || token.length > 1024) return null;
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length > 0) return null;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await importKey(secret),
      fromBase64Url(signature),
      encoder.encode(`session.${payload}`)
    );
    if (!valid) return null;
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as {
      i?: unknown;
      n?: unknown;
      e?: unknown;
    };
    const username = sanitizeName(data.n);
    if (typeof data.i !== "string" || !username) return null;
    if (typeof data.e !== "number" || data.e <= now) return null;
    return { id: data.i, username };
  } catch {
    return null;
  }
};

/** Lets us count per visitor without storing or passing around raw IPs. */
export const hashIp = async (ip: string, secret: string): Promise<string> => {
  const digest = await crypto.subtle.sign(
    "HMAC",
    await importKey(secret),
    encoder.encode(`ip.${ip}`)
  );
  return toBase64Url(new Uint8Array(digest).slice(0, 12));
};

/** One IPv6 customer usually holds a whole /64, so count that as one visitor. */
export const clientIp = (request: Request): string => {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = ip.includes("::") ? Math.max(0, 8 - left.length - right.length) : 0;
  const groups = [...left, ...Array<string>(zeros).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => group.toLowerCase().padStart(4, "0")).join(":");
};
