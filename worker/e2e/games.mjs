// Whole games over real WebSockets, for every table size.
import { assert, checkFinished, LocalWorker, Player, runSuite, startTable, waitFor } from "./lib.mjs";

const server = new LocalWorker(8710);

const playOut = async (humans, bots) => {
  const { players, host } = await startTable(server, humans, bots);
  await Promise.all(players.map((player) => player.play()));
  await checkFinished(players);
  return { players, host };
};

await runSuite("games", server, {
  "2 players": () => playOut(2),
  "3 players": () => playOut(3),
  "4 players": () => playOut(4),

  "2 humans with an easy and an expert bot, then a rematch": async () => {
    const { players, host } = await playOut(2, ["easy", "expert"]);
    const bots = host.room.players.filter((player) => player.bot).map((player) => player.bot);
    assert(bots.sort().join() === "easy,expert", "bots keep their own difficulty");
    const lastVersion = host.game.stateVersion;
    host.send({ type: "start" });
    await waitFor(() => players.every((player) => player.room.status === "playing"), "the rematch");
    await waitFor(() => players.every((player) => player.game.stateVersion > lastVersion && !player.game.isGameOver), "a new game");
    await Promise.all(players.map((player) => player.play()));
    await checkFinished(players);
  },

  "1 human with three bots of different difficulty": () => playOut(1, ["medium", "hard", "expert"]),

  "the lobby lists public rooms while they are open": async () => {
    let rooms = null;
    const lobby = server.socket("/api/lobby/ws", "splendor.v1");
    lobby.onmessage = ({ data }) => { ({ rooms } = JSON.parse(data)); };
    const ann = await Player.create(server, "Ann");
    const open = await ann.createRoom();
    const hidden = await ann.createRoom({ visibility: "private" });
    await waitFor(() => rooms?.some((room) => room.code === open), "the public room");
    assert(!rooms.some((room) => room.code === hidden), "private rooms stay private");
    await ann.connect(open);
    ann.send({ type: "leave" });
    await waitFor(() => !rooms.some((room) => room.code === open), "the closed room to go");
    lobby.close();
  },
});
