# Contracts between workstreams

Temporary coordination notes. Types of record: `shared/onlineTypes.ts`,
`shared/game/*`. Do not edit `shared/game/**`, `shared/types/**` or
`shared/onlineTypes.ts` without telling the coordinator.

## Ownership
- **Backend**: `worker/**`, `wrangler.jsonc`, `shared/protocol/**`, `src/network/**`,
  `src/store/onlineSessionStore.ts`, `online.e2e.test.mjs`, `server/**` (retiring it), vite proxy, README.
- **AI**: `shared/ai/**`, `ai/**` (Rust/Python training), `scripts/**`, `docs/strategy*`.
- **UI**: `src/App.tsx`, `src/main.tsx`, `src/theme*`, `src/components/**`, `src/features/**`,
  `src/store/gameStore.ts`, `src/hooks/**`, `public/**`, `index.html`, `e2e.test.mjs`.

## AI API (shared/ai/index.ts)
```ts
type AiDifficulty = "easy" | "medium" | "hard" | "expert"; // == BotDifficulty
interface AiAgent { pickAction(state: GameServerState, playerIndex: number): OnlineGameAction }
// Lazy so model weights stay out of the main bundle. Works in browser, Node, workerd.
loadAgent(difficulty: AiDifficulty, playerCount: number): Promise<AiAgent>
```
`pickAction` is synchronous, always legal, handles pending noble selection
(returns `select_noble`) and returns to 10 tokens (`discard`), and never reads
hidden information (deck order, opponents' `faceDown` reserves). Budget: <= 300 ms
on a phone for expert, <= 10 ms for the others.

## Online store API (src/store/onlineSessionStore.ts, zustand)
```ts
user: { id: string; username: string } | null
status: "disconnected" | "connecting" | "connected"
publicRooms: PublicRoomState[]      // live lobby list
room: RoomState | null
gameState: GamePublicState | null   // already redacted for this viewer
error: string | null
pendingAction: boolean              // action sent, not yet confirmed
initialize(): Promise<void>         // restores session + current room
setName(name: string): Promise<boolean>  // guest session; names need not be unique
logout(): void
clearError(): void
watchLobby(): () => void            // subscribe to publicRooms; returns unsubscribe
createRoom(settings: RoomSettings): Promise<string | null>  // room code
joinRoom(code: string): Promise<boolean>
leaveRoom(): Promise<void>          // mid-game: seat becomes autoplay
updateSettings(settings: RoomSettings): void   // host, while waiting
addBot(difficulty: BotDifficulty): void        // host, while waiting
removePlayer(userId: string): void             // host, while waiting; bot or human
startGame(): void                   // host; >= 2 seats; also starts a rematch when finished
resumeControl(): void               // take a seat back from autoplay
sendGameAction(action: OnlineGameAction): void
```
Invite links are `/r/CODE`; the static host must fall back to index.html.
