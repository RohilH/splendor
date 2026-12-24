import { useState } from "react";
import type { BotDifficulty } from "../../../shared/onlineTypes";
import { Icon } from "../../art/icons";
import { botName } from "../../game/bots";
import { navigate } from "../../lib/router";
import { load, save } from "../../lib/storage";
import { useGameStore } from "../../store/gameStore";
import { DifficultyPicker } from "../../ui/DifficultyPicker";
import { Page } from "../../ui/Page";
import { Segmented } from "../../ui/Segmented";

interface Seat {
  kind: "human" | "bot";
  name: string;
  difficulty: BotDifficulty;
}

interface Setup {
  seats: Seat[];
  shuffle: boolean;
}

type Mode = "computer" | "friends";

const human = (name = ""): Seat => ({ kind: "human", name, difficulty: "medium" });
const DEFAULTS: Record<Mode, Setup> = {
  computer: { seats: [human(), { kind: "bot", name: "", difficulty: "medium" }], shuffle: true },
  friends: { seats: [human(), human()], shuffle: true },
};

const isSetup = (value: Setup | null): value is Setup =>
  Array.isArray(value?.seats) && value.seats.length >= 2 && value.seats.length <= 4;

const humanName = (seats: Seat[], index: number): string => {
  const typed = seats[index].name.trim();
  if (typed) return typed;
  const alone = seats.filter((seat) => seat.kind === "human").length === 1;
  return alone ? "You" : `Player ${index + 1}`;
};

export const SetupScreen = ({ mode }: { mode: Mode }) => {
  const key = `fivestone.setup.${mode}`;
  const [setup, setSetup] = useState<Setup>(() => {
    const last = load<Setup | null>(key, null);
    return isSetup(last) ? last : DEFAULTS[mode];
  });
  const { seats } = setup;
  const humans = seats.filter((seat) => seat.kind === "human").length;

  const change = (index: number, patch: Partial<Seat>) =>
    setSetup((now) => ({ ...now, seats: now.seats.map((seat, i) => (i === index ? { ...seat, ...patch } : seat)) }));

  const start = () => {
    save(key, setup);
    const names: string[] = seats.map((seat, i) => (seat.kind === "human" ? humanName(seats, i) : ""));
    seats.forEach((seat, i) => {
      if (seat.kind === "bot") names[i] = botName(names);
    });
    const order = seats.map((_, i) => i);
    if (setup.shuffle) {
      for (let i = order.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    useGameStore.getState().initializeGame(
      seats.length,
      order.map((i) => names[i]),
      false,
      order.map((i) => (seats[i].kind === "bot" ? seats[i].difficulty : null)),
    );
    navigate("/play", true);
  };

  return (
    <Page
      title={mode === "computer" ? "Play vs computer" : "Pass and play"}
      onBack={() => navigate("/")}
      footer={
        <button type="button" className="button button-primary button-wide" disabled={humans === 0} onClick={start}>
          {humans === 0 ? "Add at least one person" : "Deal the cards"}
        </button>
      }
    >
      <ol className="seats">
        {seats.map((seat, index) => (
          <li key={index} className={`seat seat-${seat.kind}`}>
            <div className="seat-top">
              <Segmented
                label={`Seat ${index + 1} is played by`}
                value={seat.kind}
                onChange={(kind) => change(index, { kind })}
                options={[
                  {
                    value: "human",
                    label: (
                      <>
                        <Icon name="person" /> Person
                      </>
                    ),
                  },
                  {
                    value: "bot",
                    label: (
                      <>
                        <Icon name="bot" /> Computer
                      </>
                    ),
                  },
                ]}
              />
              {seats.length > 2 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove seat ${index + 1}`}
                  onClick={() => setSetup((now) => ({ ...now, seats: now.seats.filter((_, i) => i !== index) }))}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
            {seat.kind === "human" ? (
              <input
                className="field"
                aria-label={`Name for seat ${index + 1}`}
                placeholder={humans === 1 ? "Your name (optional)" : `Player ${index + 1}`}
                maxLength={16}
                autoComplete="off"
                value={seat.name}
                onChange={(event) => change(index, { name: event.target.value })}
              />
            ) : (
              <DifficultyPicker
                label={`Difficulty for seat ${index + 1}`}
                value={seat.difficulty}
                onChange={(difficulty) => change(index, { difficulty })}
              />
            )}
          </li>
        ))}
      </ol>
      {seats.length < 4 && (
        <button
          type="button"
          className="button button-wide add-seat"
          onClick={() =>
            setSetup((now) => ({
              ...now,
              seats: [...now.seats, mode === "computer" ? { ...now.seats[now.seats.length - 1], kind: "bot", name: "" } : human()],
            }))
          }
        >
          <Icon name="plus" /> Add {mode === "computer" ? "an opponent" : "a player"}
        </button>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={setup.shuffle}
          onChange={(event) => setSetup((now) => ({ ...now, shuffle: event.target.checked }))}
        />
        Shuffle who goes first
      </label>
    </Page>
  );
};
