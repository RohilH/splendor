import type { Lobby } from "./lobby";
import type { Room } from "./room";

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<Room>;
  LOBBY: DurableObjectNamespace<Lobby>;
  API_LIMIT: RateLimit;
  SOCKET_LIMIT: RateLimit;
  SESSION_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  TUNING?: string;
}

/** There is exactly one lobby. */
export const getLobby = (env: Env): DurableObjectStub<Lobby> =>
  env.LOBBY.getByName("main");
