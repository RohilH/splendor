import { useState } from "react";
import { BRAND, TAGLINE } from "../../brand";
import { Gem } from "../../art/gems";
import { Icon, type IconName } from "../../art/icons";
import { CardScene } from "../../art/CardScene";
import { level1Cards, level2Cards, level3Cards } from "../../data/gameData";
import { SUITS, pointsOf } from "../../game/rules";
import { navigate } from "../../lib/router";
import { useSettings } from "../../lib/settings";
import { useGameStore } from "../../store/gameStore";
import { HowToPlay } from "./HowToPlay";

const POSTERS = [
  level3Cards.find((card) => card.gem === "sapphire"),
  level2Cards.find((card) => card.gem === "ruby"),
  level3Cards.find((card) => card.gem === "emerald"),
  level2Cards.find((card) => card.gem === "diamond"),
  level3Cards.find((card) => card.gem === "onyx"),
  level1Cards.find((card) => card.gem === "sapphire"),
].filter((card) => card !== undefined);

const Entry = ({
  icon,
  title,
  text,
  primary,
  onClick,
}: {
  icon: IconName;
  title: string;
  text: string;
  primary?: boolean;
  onClick: () => void;
}) => (
  <button type="button" className={`entry ${primary ? "entry-primary" : ""}`} onClick={onClick}>
    <Icon name={icon} />
    <span>
      <b>{title}</b>
      <small>{text}</small>
    </span>
    <Icon name="next" className="entry-arrow" />
  </button>
);

export const HomeScreen = () => {
  const [help, setHelp] = useState(false);
  const { sound, toggleSound } = useSettings();
  const saved = useGameStore((state) => state.gameState);
  const unfinished = saved && !saved.isGameOver ? saved : null;
  return (
    <div className="home">
      <div className="home-art" aria-hidden="true">
        {POSTERS.map((card, i) => (
          <CardScene key={i} card={card} />
        ))}
      </div>
      <main className="home-main">
        <div className="home-title">
          <span className="home-gems" aria-hidden="true">
            {SUITS.map((gem) => (
              <Gem key={gem} gem={gem} />
            ))}
          </span>
          <h1>{BRAND}</h1>
          <p>{TAGLINE}</p>
        </div>
        <nav className="home-entries" aria-label="Play">
          {unfinished && (
            <Entry
              primary
              icon="undo"
              title="Resume your game"
              text={unfinished.players.map((player) => `${player.name} ${pointsOf(player)}`).join(" · ")}
              onClick={() => navigate("/play")}
            />
          )}
          <Entry
            primary={!unfinished}
            icon="globe"
            title="Play online"
            text="Join an open room or invite friends"
            onClick={() => navigate("/online")}
          />
          <Entry icon="bot" title="Play vs computer" text="One to three opponents, each at its own level" onClick={() => navigate("/new/computer")} />
          <Entry icon="people" title="Pass and play" text="Share this screen, add computers if you like" onClick={() => navigate("/new/friends")} />
          <div className="home-small">
            <button type="button" className="button" onClick={() => setHelp(true)}>
              <Icon name="help" /> How to play
            </button>
            <button type="button" className="button" role="switch" aria-checked={sound} aria-label="Sound" onClick={toggleSound}>
              <Icon name={sound ? "soundOn" : "soundOff"} /> {sound ? "Sound on" : "Sound off"}
            </button>
          </div>
        </nav>
      </main>
      {help && <HowToPlay onClose={() => setHelp(false)} />}
    </div>
  );
};
