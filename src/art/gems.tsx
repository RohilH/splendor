import type { GemType } from "../types/game";

/**
 * Every gem has its own silhouette, so colour is never the only cue:
 * diamond = rhombus, sapphire = drop, emerald = cut rectangle,
 * ruby = downward shield, onyx = round cabochon, gold = eight-point star.
 */
export const GEM_LABEL: Record<GemType, string> = {
  diamond: "Diamond",
  sapphire: "Sapphire",
  emerald: "Emerald",
  ruby: "Ruby",
  onyx: "Onyx",
  gold: "Gold",
};

/** Text colour that reads on the gem's face. */
export const GEM_INK: Record<GemType, string> = {
  diamond: "#12303d",
  sapphire: "#ffffff",
  emerald: "#ffffff",
  ruby: "#ffffff",
  onyx: "#ffffff",
  gold: "#3a2400",
};

type Shape = { outline: string; base: string; facets: Array<[string, string]>; rim: string };

const SHAPES: Record<GemType, Shape> = {
  diamond: {
    outline: "M20 1.5 38.5 20 20 38.5 1.5 20Z",
    base: "#e3f1f5",
    rim: "#8fb4c2",
    facets: [
      ["M20 1.5 38.5 20H29L20 11Z", "#ffffff"],
      ["M20 1.5 1.5 20H11L20 11Z", "#f4fbfd"],
      ["M38.5 20 20 38.5V29L29 20Z", "#a9cbd7"],
      ["M1.5 20 20 38.5V29L11 20Z", "#c8e0e8"],
    ],
  },
  sapphire: {
    outline: "M20 1C26 9 34.5 15.5 34.5 25A14.5 14 0 0 1 5.5 25C5.5 15.5 14 9 20 1Z",
    base: "#2a6fd6",
    rim: "#123f86",
    facets: [
      ["M20 1C14 9 5.5 15.5 5.5 25H12.5C12.5 18 17 13.5 20 9Z", "#6fa8f5"],
      ["M20 1C26 9 34.5 15.5 34.5 25H27.5C27.5 18 23 13.5 20 9Z", "#4287e8"],
      ["M5.5 25A14.5 14 0 0 0 34.5 25H27.5A7.5 7 0 0 1 12.5 25Z", "#1a53ab"],
    ],
  },
  emerald: {
    outline: "M12 2H28L35 9V31L28 38H12L5 31V9Z",
    base: "#16875a",
    rim: "#07492f",
    facets: [
      ["M12 2H28L35 9 28.5 11.5 25.5 9H14.500L11.5 11.5 5 9Z", "#5fcb99"],
      ["M5 9 11.5 11.500V28.500L5 31Z", "#34a877"],
      ["M35 9 28.5 11.500V28.500L35 31Z", "#0f6c46"],
      ["M5 31 11.5 28.5 14.5 31H25.500L28.5 28.5 35 31 28 38H12Z", "#0a5537"],
    ],
  },
  ruby: {
    outline: "M7 4.500C15 2 25 2 33 4.5 36 6 38 9 37.5 12.5 35 23 28 33 20 39 12 33 5 23 2.5 12.5 2 9 4 6 7 4.500Z",
    base: "#d0313f",
    rim: "#7a0f1c",
    facets: [
      ["M7 4.500C15 2 25 2 33 4.500L28 11H12Z", "#f58a86"],
      ["M7 4.500C4 6 2 9 2.5 12.5 5 23 12 33 20 39V31L10 14 12 11Z", "#e6525a"],
      ["M33 4.500C36 6 38 9 37.5 12.5 35 23 28 33 20 39V31L30 14 28 11Z", "#a31b2b"],
    ],
  },
  onyx: {
    outline: "M20 2A18 18 0 1 1 20 38 18 18 0 0 1 20 2Z",
    base: "#2b2f38",
    rim: "#8d97a8",
    facets: [
      ["M5 14A16.5 16.5 0 0 1 29 6C20 6.5 11 11 8 21 5.5 19 4.5 16.5 5 14Z", "#6d7688"],
      ["M36.5 20A16.5 16.5 0 0 1 12 34.500C24 34 33 28 36.5 20Z", "#14161b"],
    ],
  },
  gold: {
    outline:
      "M20 1 25.2 7.5 33.4 6.6 32.5 14.8 39 20 32.5 25.2 33.4 33.4 25.2 32.5 20 39 14.8 32.5 6.6 33.4 7.5 25.2 1 20 7.5 14.8 6.6 6.6 14.8 7.500Z",
    base: "#f4b52a",
    rim: "#8f5c00",
    facets: [
      ["M20 1 25.2 7.5 20 11 14.8 7.500ZM6.6 6.6 14.8 7.5 13.6 13.6 7.5 14.800ZM1 20 7.5 14.8 11 20 7.5 25.200Z", "#ffdf87"],
      ["M39 20 32.5 25.2 29 20 32.5 14.800ZM33.4 33.4 25.2 32.5 26.4 26.4 32.5 25.200ZM20 39 14.8 32.5 20 29 25.2 32.500Z", "#d08a0c"],
    ],
  },
};

const GEMS = Object.keys(SHAPES) as GemType[];

/** Rendered once at the app root; every gem on screen is a <use> of these. */
export const GemSprite = () => (
  <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
    <defs>
      {GEMS.map((gem) => {
        const shape = SHAPES[gem];
        return (
          <symbol key={gem} id={`gem-${gem}`} viewBox="0 0 40 40">
            <path d={shape.outline} fill={shape.base} />
            {shape.facets.map(([d, fill]) => (
              <path key={d} d={d} fill={fill} />
            ))}
            <path d={shape.outline} fill="none" stroke={shape.rim} strokeWidth="1.6" strokeLinejoin="round" />
          </symbol>
        );
      })}
      {GEMS.map((gem) => (
        <symbol key={gem} id={`pip-${gem}`} viewBox="0 0 40 40">
          <path
            d={SHAPES[gem].outline}
            fill={SHAPES[gem].base}
            stroke={SHAPES[gem].rim}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </symbol>
      ))}
    </defs>
  </svg>
);

export const Gem = ({ gem, className }: { gem: GemType; className?: string }) => (
  <svg className={`gem ${className ?? ""}`} viewBox="0 0 40 40" aria-hidden="true">
    <use href={`#gem-${gem}`} />
  </svg>
);

/** A flat gem silhouette with a number on it: the unit of cost everywhere. */
export const Pip = ({
  gem,
  value,
  className,
}: {
  gem: GemType;
  value: number | string;
  className?: string;
}) => (
  <svg className={`pip ${className ?? ""}`} viewBox="0 0 40 40" aria-hidden="true" data-gem={gem}>
    <use href={`#pip-${gem}`} />
    <text x="20" y={gem === "sapphire" ? 32 : gem === "ruby" ? 26 : 28.5} fill={GEM_INK[gem]} textAnchor="middle">
      {value}
    </text>
  </svg>
);
