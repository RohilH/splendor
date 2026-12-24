// Lost connections and lost servers in the middle of a game.
import { assert, checkFinished, LocalWorker, runSuite, sleep, startTable, waitFor } from "./lib.mjs";

const server = new LocalWorker(8720, { disconnectGrace: 1_500 });

await runSuite("resilience", server, {
  "a player drops out and comes back": async () => {
    const { code, players } = await startTable(server, 3);
    const [stays, , drops] = players;
    const others = players.filter((player) => player !== drops);
    await Promise.all(players.map((player) => player.play(() => stays.game.stateVersion >= 12)));

    drops.socket.close();
    await waitFor(() => !stays.seat(drops.id).connected, "the others to notice");
    const before = stays.game.stateVersion;
    // The game goes on without them: a bot covers their turns.
    await Promise.all(others.map((player) => player.play(() => stays.game.stateVersion >= before + 7)));
    assert(stays.seat(drops.id).autoplay, "a bot took over after repeated absence");

    await drops.connect(code, "resume");
    assert(drops.game, "the returning player sees the table");
    drops.send({ type: "resume" });
    await waitFor(() => !drops.seat().autoplay, "the seat back");
    drops.moves = 0;
    await Promise.all(players.map((player) => player.play()));
    assert(drops.moves > 0, "they play their own turns again");
    await checkFinished(players);
  },

  "the server is killed mid-game and restarted": async () => {
    const { code, players } = await startTable(server, 2, ["medium", "hard"]);
    const [host] = players;
    await Promise.all(players.map((player) => player.play(() => host.game.stateVersion >= 16)));
    await sleep(300);
    const before = JSON.stringify(host.game.players.map((player) => player.userId));
    const version = host.game.stateVersion;

    await server.kill();
    await waitFor(() => players.every((player) => player.closed), "connections to drop");
    await server.start();

    for (const player of players) await player.connect(code, "resume");
    assert(host.game.stateVersion >= version, "no move was lost");
    assert(JSON.stringify(host.game.players.map((player) => player.userId)) === before, "same table");
    await Promise.all(players.map((player) => player.play()));
    await checkFinished(players);
  },
});
