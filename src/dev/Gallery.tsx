import { Gem, Pip } from "../art/gems";
import { CardBackArt, CardScene } from "../art/CardScene";
import { Portrait, patronOf } from "../art/patrons";
import { level1Cards, level2Cards, level3Cards, nobles } from "../data/gameData";
import type { GemType } from "../types/game";

const GEMS: GemType[] = ["diamond", "sapphire", "emerald", "ruby", "onyx", "gold"];

/** Dev-only contact sheet of the artwork: open /?gallery while developing. */
export default function Gallery() {
  const suits = GEMS.slice(0, 5);
  return (
    <div style={{ padding: 16, background: "#14262d", height: "100%", overflow: "auto" }}>
      <style>{".gallery-gem,.gallery-pip{width:40px}.gallery-back{width:60px}.gallery-card{width:100%;aspect-ratio:1}"}</style>
      <div style={{ display: "flex", gap: 8 }}>
        {GEMS.map((g) => <Gem key={g} gem={g} className="gallery-gem" />)}
        {GEMS.map((g) => <Pip key={g} gem={g} value={4} className="gallery-pip" />)}
        {([1, 2, 3] as const).map((l) => <CardBackArt key={l} level={l} className="gallery-back" />)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 8, marginTop: 8 }}>
        {[level1Cards, level2Cards, level3Cards].flatMap((deck) =>
          suits.map((s) => {
            return (
              <div key={`${s}${deck[0].level}`} style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 4 }}>
                {deck.filter((c) => c.gem === s).map((card, i) => <CardScene key={i} card={card} className="gallery-card" />)}
              </div>
            );
          }),
        )}
        {nobles.map((n) => (
          <figure key={n.id} style={{ margin: 0 }}>
            <Portrait id={n.id} className="gallery-card" />
            <figcaption>{patronOf(n.id).name}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
