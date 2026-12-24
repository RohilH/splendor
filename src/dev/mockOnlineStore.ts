import { create } from "zustand";
import { applyGameAction, createInitialGameState, toPublicGameState, type GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, PublicRoomState, RoomPlayer, RoomState } from "../../shared/onlineTypes";
import { loadAgent } from "../ai/loadAgent";
import { setOnlineStore, type OnlineSessionApi } from "../features/online/onlineStore";

/**
 * Development stand-in for the online store: /online?mock=<scene>.
 * Scenes: new (no name yet), lobby, empty, waiting, guest, playing,
 * reconnecting, autoplay, error.
 */
const ME = "me";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const row = (code: string, hostName: string, playerCount: number, maxPlayers: number, turnSeconds: number, status: PublicRoomState["status"] = "waiting"): PublicRoomState => ({
  code, hostName, playerCount, maxPlayers, turnSeconds, status, playerNames: [hostName], updatedAt: Date.now(),
});
const ROOMS = [row("KESTREL", "Amara", 2, 4, 60), row("BRINE4", "Tomasz", 1, 2, 0), row("OAK77", "Lin", 3, 4, 120), row("FULL22", "Dee", 4, 4, 60, "playing")];

const person = (userId: string, username: string, extra: Partial<RoomPlayer> = {}): RoomPlayer => ({ userId, username, connected: true, ...extra });

const makeRoom = (hostUserId: string, players: RoomPlayer[]): RoomState => ({
  code: "QUARTZ", hostUserId, players, settings: { visibility: "public", maxPlayers: 4, turnSeconds: 60 },
  status: "waiting", started: false, turnDeadline: null, serverNow: Date.now(),
});

export const installMock = async (scene: string): Promise<void> => {
  let server: GameServerState | null = null;
  let botCount = 0;

  const store = create<OnlineSessionApi>((set, get) => {
    const patchRoom = (patch: Partial<RoomState>) => {
      const { room } = get();
      if (room) set({ room: { ...room, ...patch, serverNow: Date.now() } });
    };
    const publish = (next: GameServerState) => {
      server = next;
      const { room } = get();
      if (!room) return;
      // Pretend the server clock is an hour ahead, to exercise skew correction.
      const serverNow = Date.now() + 3_600_000;
      set({
        gameState: toPublicGameState(next, ME),
        pendingAction: false,
        room: { ...room, status: next.isGameOver ? "finished" : "playing", started: true, serverNow, turnDeadline: next.isGameOver ? null : serverNow + 60_000 },
      });
      void runBots(next);
    };
    const runBots = async (state: GameServerState) => {
      const { room } = get();
      const actor = state.players[state.currentPlayer];
      const seat = room?.players.find((player) => player.userId === actor.userId);
      if (state.isGameOver || !seat || (seat.userId === ME && !seat.autoplay)) return;
      await wait(1100);
      const agent = await loadAgent(seat.bot ?? "medium", state.players.length);
      if (server !== state) return;
      const result = applyGameAction(state, actor.userId, agent.pickAction(state, state.currentPlayer));
      publish(result.error ? applyGameAction(state, actor.userId, { type: "end_turn" }).state : result.state);
    };
    return {
      user: scene === "new" ? null : { id: ME, username: "Robin" },
      status: "connected",
      publicRooms: scene === "empty" ? [] : ROOMS,
      room: null,
      gameState: null,
      error: scene === "error" ? "That room is full. Pick another or create your own." : null,
      pendingAction: false,
      initialize: async () => undefined,
      setName: async (username) => (await wait(150), set({ user: { id: ME, username } }), true),
      logout: () => set({ user: null }),
      clearError: () => set({ error: null }),
      watchLobby: () => () => undefined,
      createRoom: async (settings) => {
        await wait(150);
        set({ room: { ...makeRoom(ME, [person(ME, get().user?.username ?? "Robin")]), settings }, error: null });
        return "QUARTZ";
      },
      joinRoom: async (code) => {
        await wait(150);
        if (code === "NOPE") {
          set({ error: "No room with that code. Check it and try again." });
          return false;
        }
        set({ room: { ...makeRoom("a", [person("a", "Amara"), person(ME, get().user?.username ?? "Robin")]), code }, error: null });
        return true;
      },
      leaveRoom: async () => {
        server = null;
        set({ room: null, gameState: null });
      },
      updateSettings: (settings) => patchRoom({ settings }),
      addBot: (bot) => patchRoom({ players: [...(get().room?.players ?? []), person(`bot${botCount}`, ["Pilar", "Bram", "Noor", "Osei"][botCount++ % 4], { bot })] }),
      setBotDifficulty: (userId, bot: BotDifficulty) => patchRoom({ players: (get().room?.players ?? []).map((p) => (p.userId === userId ? { ...p, bot } : p)) }),
      removePlayer: (userId) => patchRoom({ players: (get().room?.players ?? []).filter((p) => p.userId !== userId) }),
      startGame: () => publish(createInitialGameState((get().room?.players ?? []).map((p) => ({ userId: p.userId, name: p.username })))),
      resumeControl: () => patchRoom({ players: (get().room?.players ?? []).map((p) => (p.userId === ME ? { ...p, autoplay: false } : p)) }),
      sendGameAction: (action) => {
        if (!server) return;
        set({ pendingAction: true });
        const sent = server;
        void wait(180).then(() => {
          const result = applyGameAction(sent, ME, action);
          if (result.error) set({ error: result.error, pendingAction: false });
          else publish(result.state);
        });
      },
    };
  });

  const table = [person(ME, "Robin"), person("a", "Amara", { bot: "hard" }), person("b", "Tomasz", { autoplay: true }), person("c", "Lin", { bot: "expert" })];
  if (scene === "waiting") store.setState({ room: makeRoom(ME, [table[0], person("a", "Amara"), person("bot9", "Pilar", { bot: "expert" })]) });
  if (scene === "guest") store.setState({ room: makeRoom("a", [person("a", "Amara"), table[0]]) });
  if (["playing", "reconnecting", "autoplay"].includes(scene)) {
    const players = scene === "autoplay" ? [{ ...table[0], autoplay: true }, ...table.slice(1)] : table;
    store.setState({ room: makeRoom(ME, players) });
    store.getState().startGame();
  }
  if (scene === "reconnecting") store.setState({ status: "connecting" });
  setOnlineStore(store);
};
