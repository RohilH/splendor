import type { ReactNode } from "react";
import { Gem, Pip } from "../../art/gems";
import { Portrait } from "../../art/patrons";
import { level2Cards } from "../../data/gameData";
import { TOKENS } from "../../game/rules";
import { Sheet } from "../../ui/Sheet";
import { CardFace } from "../table/CardFace";

const EXAMPLE = level2Cards.find((card) => card.gem === "sapphire" && card.points === 2) ?? level2Cards[0];

const Step = ({ art, title, children }: { art: ReactNode; title: string; children: ReactNode }) => (
  <li>
    <div className="help-art" aria-hidden="true">
      {art}
    </div>
    <div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  </li>
);

export const HowToPlay = ({ onClose }: { onClose: () => void }) => (
  <Sheet title="How to play" size="large" onClose={onClose}>
    <p className="help-lead">
      Spend gem tokens on cards. Cards make later cards cheaper. Reach <b>15 points</b> first.
    </p>
    <ol className="help">
      <Step
        art={
          <span className="help-gems">
            {TOKENS.slice(0, 3).map((gem) => (
              <Gem key={gem} gem={gem} />
            ))}
          </span>
        }
        title="Take tokens"
      >
        Pick three different gems, or two of one kind if the bank holds at least four of it. You may keep ten tokens; any
        extra go back.
      </Step>
      <Step art={<CardFace card={EXAMPLE} />} title="Buy a card">
        Pay the numbers along the bottom. The gem in the corner is yours for good: it knocks one off that colour every
        time you buy. The big number is points.
      </Step>
      <Step art={<Gem gem="gold" />} title="Reserve a card">
        Set aside a card, or the unseen top of a deck, so nobody else can buy it. You also get a gold token, which stands
        in for any gem. Three reserved cards at most.
      </Step>
      <Step art={<Portrait id="noble-isabella" />} title="Win over nobles">
        Nobles look at the gems on your cards, not your tokens. Match one at the end of your turn and it joins you for
        3 points, one visit per turn.
      </Step>
      <Step
        art={
          <span className="help-gems">
            <Pip gem="ruby" value={15} />
          </span>
        }
        title="Finish the round"
      >
        When somebody reaches 15, the round is played out so all get the same number of turns. Most points wins; if level,
        whoever bought fewer cards.
      </Step>
    </ol>
    <p className="muted">You do one thing per turn: take, buy or reserve. A tick and a gold price strip mark cards you can afford.</p>
  </Sheet>
);
