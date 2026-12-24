import { PROTOCOL } from "../shared/protocol/messages";

/** Kept with each connection across hibernation. */
export interface SocketInfo {
  userId: string;
  ipKey: string;
  connectedAt: number;
}

const upgradeResponse = (client: WebSocket): Response =>
  new Response(null, {
    status: 101,
    webSocket: client,
    headers: { "Sec-WebSocket-Protocol": PROTOCOL },
  });

/**
 * Browsers hide why an upgrade failed, so refusals open the socket and close
 * it right away with a code and a reason the client can show.
 */
export const refuseSocket = (code: number, reason: string): Response => {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return upgradeResponse(client);
};

export const acceptSocket = (
  ctx: DurableObjectState,
  info: SocketInfo
): { response: Response; socket: WebSocket } => {
  const [client, server] = Object.values(new WebSocketPair());
  ctx.acceptWebSocket(server, info.userId ? [info.userId] : []);
  server.serializeAttachment(info);
  return { response: upgradeResponse(client), socket: server };
};

export const socketInfo = (socket: WebSocket): SocketInfo | null =>
  socket.deserializeAttachment() as SocketInfo | null;

export const send = (socket: WebSocket, data: string): void => {
  try {
    socket.send(data);
  } catch {
    // Already closing; the close event cleans up.
  }
};

export const close = (socket: WebSocket, code: number, reason: string): void => {
  try {
    socket.close(code, reason);
  } catch {
    // Already closed.
  }
};

export const isOpen = (socket: WebSocket): boolean =>
  socket.readyState === WebSocket.OPEN;

/** Epoch ms of the last sign of life from this connection. */
export const lastSeen = (ctx: DurableObjectState, socket: WebSocket): number =>
  Math.max(
    socketInfo(socket)?.connectedAt ?? 0,
    ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0
  );

/**
 * What the Worker tells a Durable Object about a verified connection. Built
 * from scratch per request, so clients cannot smuggle values in.
 */
export interface ConnectionContext {
  user: { id: string; username: string } | null;
  ipKey: string;
  intent: "join" | "resume";
}

const CONTEXT_HEADER = "X-Connection";

export const withContext = (url: string, context: ConnectionContext): Request =>
  new Request(url, {
    headers: {
      Upgrade: "websocket",
      [CONTEXT_HEADER]: encodeURIComponent(JSON.stringify(context)),
    },
  });

export const readContext = (request: Request): ConnectionContext =>
  JSON.parse(
    decodeURIComponent(request.headers.get(CONTEXT_HEADER) ?? "")
  ) as ConnectionContext;
