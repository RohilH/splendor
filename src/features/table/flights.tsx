import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Gem } from "../../art/gems";
import { Portrait } from "../../art/patrons";
import type { GameLogEntry, GamePublicState } from "../../../shared/onlineTypes";
import { TOKENS, type TokenMap } from "../../game/rules";
import { prefersReducedMotion } from "../../lib/settings";
import { play, type Sound } from "../../lib/sound";
import { CardBack, CardFace } from "./CardFace";

/**
 * Board pieces travel between elements marked with data-anchor:
 *   bank:<gem>  slot:<level>:<index>  deck:<level>  noble:<id>  seat:<index>
 * and, for the player at the bottom, me:<gem>  me:reserve  me:nobles.
 */
interface Flight {
  id: number;
  node: ReactNode;
  kind: "token" | "card" | "noble";
  from: DOMRect;
  to: DOMRect;
  delay: number;
}

const TOKEN_MS = 520;
const CARD_MS = 640;
const ENTRY_GAP_MS = 520;

const FlyingPiece = ({ flight, onDone }: { flight: Flight; onDone: (id: number) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const { from, to, kind } = flight;
  const width = kind === "token" ? Math.min(from.width, 44) : from.width;
  const height = kind === "token" ? width : from.height;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const x0 = from.left + (from.width - width) / 2;
    const y0 = from.top + (from.height - height) / 2;
    const x1 = to.left + (to.width - width) / 2;
    const y1 = to.top + (to.height - height) / 2;
    const end = kind === "token" ? 0.62 : Math.min(0.9, Math.max(0.18, Math.min(to.width / width, to.height / height)));
    const lift = Math.min(70, Math.hypot(x1 - x0, y1 - y0) * 0.16);
    const at = (x: number, y: number, scale: number, turn: number) =>
      `translate(${x}px, ${y}px) scale(${scale}) rotate(${turn}deg)`;
    const animation = el.animate(
      [
        { transform: at(x0, y0, 1, 0), opacity: 1 },
        {
          transform: at((x0 + x1) / 2, (y0 + y1) / 2 - lift, kind === "token" ? 1.15 : 1.04, kind === "token" ? 0 : -3),
          opacity: 1,
          offset: 0.45,
        },
        { transform: at(x1, y1, end, 0), opacity: 1, offset: 0.9 },
        { transform: at(x1, y1, end * 0.9, 0), opacity: 0 },
      ],
      {
        duration: kind === "token" ? TOKEN_MS : CARD_MS,
        delay: flight.delay,
        easing: "cubic-bezier(.45,.05,.25,1)",
        fill: "both",
      },
    );
    animation.onfinish = () => onDone(flight.id);
    return () => animation.cancel();
  }, [flight, from, to, kind, width, height, onDone]);

  return (
    <div ref={ref} className={`flyer flyer-${kind}`} style={{ width, height }}>
      {flight.node}
    </div>
  );
};

let nextFlight = 1;

export const useFlights = (game: GamePublicState, viewer: number) => {
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef<GamePublicState>(game);
  const vanished = useRef(new Map<string, DOMRect>());
  const [flights, setFlights] = useState<Flight[]>([]);

  const done = useCallback((id: number) => setFlights((all) => all.filter((flight) => flight.id !== id)), []);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = game;
    const lastSeq = before.log[before.log.length - 1]?.seq ?? 0;
    const fresh = game.log.filter((entry) => entry.seq > lastSeq);

    const rect = (anchor: string): DOMRect | undefined => {
      const found = root.current?.querySelector(`[data-anchor="${anchor}"]`)?.getBoundingClientRect();
      return found && found.width > 0 ? found : vanished.current.get(anchor);
    };
    const target = (entry: GameLogEntry, spot: string) =>
      (entry.playerIndex === viewer ? rect(`me:${spot}`) : undefined) ?? rect(`seat:${entry.playerIndex}`);

    // A new game (or a reconnect that skipped many moves) starts quietly.
    if (fresh.length > 0 && fresh.length <= 8 && game.stateVersion > before.stateVersion) {
      const planned: Flight[] = [];
      const fly = (
        kind: Flight["kind"],
        node: ReactNode,
        from: DOMRect | undefined,
        to: DOMRect | undefined,
        delay: number,
      ) => {
        if (from && to) planned.push({ id: nextFlight++, kind, node, from, to, delay });
      };
      const flyTokens = (tokens: TokenMap, entry: GameLogEntry, toBank: boolean, delay: number) => {
        let i = 0;
        for (const gem of TOKENS) {
          for (let n = 0; n < (tokens[gem] ?? 0); n += 1, i += 1) {
            const bank = rect(`bank:${gem}`);
            const seat = target(entry, gem);
            fly("token", <Gem gem={gem} />, toBank ? seat : bank, toBank ? bank : seat, delay + i * 80);
          }
        }
      };

      fresh.forEach((entry, order) => {
        const delay = order * ENTRY_GAP_MS;
        const sound = (name: Sound) => setTimeout(() => play(name), delay);
        const slot = entry.cardIndex === undefined ? "" : `slot:${entry.level}:${entry.cardIndex}`;
        switch (entry.type) {
          case "take_gems":
            flyTokens(entry.gems ?? {}, entry, false, delay);
            sound("token");
            break;
          case "purchase_card":
          case "purchase_reserved_card": {
            const was = before.players[entry.playerIndex]?.gems;
            const now = game.players[entry.playerIndex]?.gems;
            if (was && now) {
              const paid: TokenMap = {};
              for (const gem of TOKENS) paid[gem] = Math.max(0, was[gem] - now[gem]);
              flyTokens(paid, entry, true, delay);
            }
            if (entry.card && entry.type === "purchase_card") {
              fly("card", <CardFace card={entry.card} />, rect(slot), target(entry, entry.card.gem), delay + 120);
            }
            sound("buy");
            break;
          }
          case "reserve_card":
          case "reserve_deck": {
            const level = entry.level ?? 1;
            const from = entry.type === "reserve_deck" ? rect(`deck:${level}`) : rect(slot);
            const face = entry.card ? <CardFace card={entry.card} /> : <CardBack level={level} />;
            fly("card", face, from, target(entry, "reserve"), delay);
            if (entry.gainedGold) flyTokens({ gold: 1 }, entry, false, delay + 160);
            sound("reserve");
            break;
          }
          case "noble":
            if (entry.noble) {
              const { id } = entry.noble;
              fly("noble", <Portrait id={id} />, rect(`noble:${id}`), target(entry, "nobles"), delay);
              sound("noble");
            }
            break;
        }
        if (entry.discard) flyTokens(entry.discard, entry, true, delay + 420);
      });
      if (!prefersReducedMotion() && document.visibilityState === "visible") {
        setFlights((all) => [...all, ...planned]);
      }
    }

    // Nobles leave the board as they are won, so remember where they stood.
    vanished.current.clear();
    root.current?.querySelectorAll<HTMLElement>('[data-anchor^="noble:"]').forEach((el) => {
      vanished.current.set(el.dataset.anchor ?? "", el.getBoundingClientRect());
    });
  }, [game, viewer]);

  const layer = (
    <div className="flyers" aria-hidden="true">
      {flights.map((flight) => (
        <FlyingPiece key={flight.id} flight={flight} onDone={done} />
      ))}
    </div>
  );
  return { root, layer };
};
