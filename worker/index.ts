import {
  AUTH_PROTOCOL_PREFIX,
  CLOSE,
  normalizeRoomCode,
  parseRoomSettings,
  sanitizeName,
  type SessionResponse,
} from "../shared/protocol/messages";
import { getLobby, type Env } from "./env";
import {
  clientIp,
  createToken,
  hashIp,
  MIN_SECRET_LENGTH,
  usableSecret,
  verifyToken,
  type SessionUser,
} from "./session";
import { refuseSocket, withContext } from "./sockets";

export { Lobby } from "./lobby";
export { Room } from "./room";

const MAX_BODY_LENGTH = 4096;
/** No 0/O or 1/I: codes get read out loud. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown): Response =>
  Response.json(body, { status, headers: SECURITY_HEADERS });

/** Browsers always send Origin where it matters; tools like curl send none. */
const isAllowedOrigin = (request: Request, env: Env): boolean => {
  const origin = request.headers.get("Origin");
  if (origin === null || origin === new URL(request.url).origin) return true;
  return (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, ""))
    .some((entry) => entry !== "" && entry === origin);
};

const withCors = (response: Response, request: Request): Response => {
  const origin = request.headers.get("Origin");
  if (!origin || origin === new URL(request.url).origin) return response;
  const result = new Response(response.body, response);
  result.headers.set("Access-Control-Allow-Origin", origin);
  result.headers.set("Access-Control-Allow-Methods", "GET, POST");
  result.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  result.headers.set("Access-Control-Max-Age", "86400");
  result.headers.append("Vary", "Origin");
  return result;
};

const readJson = async (request: Request): Promise<Record<string, unknown>> => {
  if (!request.headers.get("Content-Type")?.includes("application/json")) {
    throw new HttpError(415, "Expected JSON.");
  }
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_LENGTH) {
    throw new HttpError(413, "Request too large.");
  }
  // Without a declared length, stop reading as soon as it is too much.
  const chunks: string[] = [];
  let length = 0;
  const decoder = new TextDecoder();
  for await (const chunk of request.body ?? []) {
    length += (chunk as Uint8Array).byteLength;
    if (length > MAX_BODY_LENGTH) throw new HttpError(413, "Request too large.");
    chunks.push(decoder.decode(chunk as Uint8Array, { stream: true }));
  }
  try {
    const body: unknown = JSON.parse(chunks.join(""));
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // Reported below.
  }
  throw new HttpError(400, "Invalid JSON.");
};

const requireSecret = (env: Env): string => {
  const secret = usableSecret(env.SESSION_SECRET);
  if (!secret) {
    throw new HttpError(503, "Online play is not configured yet. See /api/health.");
  }
  return secret;
};

const health = (env: Env): Response => {
  const problems = usableSecret(env.SESSION_SECRET)
    ? []
    : [
        `SESSION_SECRET is ${env.SESSION_SECRET ? `shorter than ${MIN_SECRET_LENGTH} characters` : "missing"}. ` +
          "Set it with: openssl rand -base64 48 | npx wrangler secret put SESSION_SECRET " +
          "(locally: npm run dev creates .dev.vars).",
      ];
  return json(problems.length === 0 ? 200 : 503, {
    ok: problems.length === 0,
    ...(problems.length > 0 ? { problems } : {}),
  });
};

/** A new guest, or the same one (same seats) with a new name or expiry. */
const createSession = async (request: Request, secret: string): Promise<Response> => {
  const body = await readJson(request);
  const username = sanitizeName(body.name);
  if (!username) throw new HttpError(400, "Please enter a name (up to 20 characters).");
  const existing = await verifyToken(body.token, secret, Date.now());
  const user: SessionUser = { id: existing?.id ?? crypto.randomUUID(), username };
  const response: SessionResponse = {
    user,
    ...(await createToken(user, secret, Date.now())),
  };
  return json(200, response);
};

const randomCode = (): string =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    // 256 is a multiple of the 32 characters, so this is unbiased.
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]
  ).join("");

const createRoom = async (
  request: Request,
  env: Env,
  secret: string,
  ipKey: string
): Promise<Response> => {
  const [scheme, token] = (request.headers.get("Authorization") ?? "").split(" ");
  const user = scheme === "Bearer" ? await verifyToken(token, secret, Date.now()) : null;
  if (!user) throw new HttpError(401, "Your session has expired. Please enter your name again.");
  const settings = parseRoomSettings((await readJson(request)).settings);
  if (!settings) throw new HttpError(400, "Those room settings are not valid.");

  const lobby = getLobby(env);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomCode();
    const reserved = await lobby.reserve(code, ipKey);
    if (!reserved.ok) {
      if (reserved.taken) continue;
      throw new HttpError(429, reserved.message);
    }
    if (await env.ROOMS.getByName(code).create(code, user, settings)) {
      return json(201, { code });
    }
  }
  throw new HttpError(503, "Could not create a room. Please try again.");
};

const openSocket = async (
  request: Request,
  env: Env,
  target: { lobby: true } | { code: string },
  ip: string
): Promise<Response> => {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    throw new HttpError(426, "Expected a WebSocket.");
  }
  const secret = usableSecret(env.SESSION_SECRET);
  if (!secret) return refuseSocket(CLOSE.unavailable, "Online play is not configured yet.");
  const ipKey = await hashIp(ip, secret);
  if (!(await env.SOCKET_LIMIT.limit({ key: ipKey })).success) {
    return refuseSocket(CLOSE.rateLimited, "Too many connections. Please wait a minute.");
  }

  if ("lobby" in target) {
    return getLobby(env).fetch(
      withContext(request.url, { user: null, ipKey, intent: "join" })
    );
  }

  // The token travels as a subprotocol: browsers cannot set other headers on a
  // WebSocket, and URLs end up in logs and histories.
  const token = (request.headers.get("Sec-WebSocket-Protocol") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(AUTH_PROTOCOL_PREFIX))
    ?.slice(AUTH_PROTOCOL_PREFIX.length);
  const user = await verifyToken(token, secret, Date.now());
  if (!user) {
    return refuseSocket(
      CLOSE.unauthorized,
      "Your session has expired. Please enter your name again."
    );
  }
  const code = normalizeRoomCode(target.code);
  if (!code) {
    return refuseSocket(CLOSE.notFound, "That room does not exist or has expired.");
  }
  const intent =
    new URL(request.url).searchParams.get("intent") === "resume" ? "resume" : "join";
  return env.ROOMS.getByName(code).fetch(
    withContext(request.url, { user, ipKey, intent })
  );
};

const handleApi = async (request: Request, env: Env, path: string): Promise<Response> => {
  if (path === "/api/health" && request.method === "GET") return health(env);

  const ip = clientIp(request);
  if (request.method === "GET") {
    if (path === "/api/lobby/ws") return openSocket(request, env, { lobby: true }, ip);
    const code = /^\/api\/rooms\/([^/]{1,16})\/ws$/.exec(path)?.[1];
    if (code) return openSocket(request, env, { code }, ip);
  }

  if (request.method === "POST" && (path === "/api/session" || path === "/api/rooms")) {
    const secret = requireSecret(env);
    const ipKey = await hashIp(ip, secret);
    if (!(await env.API_LIMIT.limit({ key: ipKey })).success) {
      throw new HttpError(429, "Too many requests. Please wait a minute.");
    }
    return path === "/api/session"
      ? createSession(request, secret)
      : createRoom(request, env, secret, ipKey);
  }
  throw new HttpError(404, "Not found.");
};

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    // Normally only /api/* gets here; see "assets" in wrangler.jsonc.
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (!isAllowedOrigin(request, env)) {
      return json(403, { message: "This site is not allowed to use this server." });
    }
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), request);
    }
    try {
      const response = await handleApi(request, env, pathname);
      return response.status === 101 ? response : withCors(response, request);
    } catch (error) {
      if (error instanceof HttpError) {
        return withCors(json(error.status, { message: error.message }), request);
      }
      console.error(`${request.method} ${pathname} failed`, error);
      return withCors(
        json(500, { message: "Something went wrong. Please try again." }),
        request
      );
    }
  },
} satisfies ExportedHandler<Env>;
