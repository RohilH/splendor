import { memo, type ReactNode } from "react";

type Look = {
  name: string;
  title: string;
  bg: string;
  halo: string;
  skin: string;
  shade: string;
  coat: string;
  trim: string;
  back?: ReactNode;
  front: ReactNode;
};

/**
 * Ten invented patrons, keyed by the engine's stable tile ids. Faces are drawn
 * on a 100x100 grid: head centred at (50, 44), shoulders from y = 72.
 */
const LOOKS: Record<string, Look> = {
  "noble-anne": {
    name: "Ottoline Varr", title: "Keeper of the observatory",
    bg: "#234a73", halo: "#3a6ea5", skin: "#e8b48c", shade: "#cf9269", coat: "#f0ead8", trim: "#e2a52f",
    back: <path d="M26 40C26 18 74 18 74 40V62H26Z" fill="#d9dde3" />,
    front: (
      <>
        <path d="M32 38C34 22 66 22 68 38 58 32 44 36 32 38Z" fill="#eef1f4" />
        <circle cx="42" cy="44" r="6" fill="none" stroke="#e2a52f" strokeWidth="2" />
        <circle cx="58" cy="44" r="6" fill="none" stroke="#e2a52f" strokeWidth="2" />
        <path d="M48 44H52" stroke="#e2a52f" strokeWidth="2" />
      </>
    ),
  },
  "noble-catherine": {
    name: "Idris Calloway", title: "Ferry magnate",
    bg: "#0f6a62", halo: "#1e8f82", skin: "#7a4a30", shade: "#5e3520", coat: "#1d2f4d", trim: "#f2c14b",
    front: (
      <>
        <path d="M28 32C32 14 68 14 72 32L74 36H26Z" fill="#1d2f4d" />
        <path d="M24 34H76V39H24Z" fill="#f2c14b" />
        <path d="M34 50C34 68 66 68 66 50 62 56 56 54 50 54S38 56 34 50Z" fill="#241510" />
        <path d="M46 57H54V59H46Z" fill="#c9836a" />
      </>
    ),
  },
  "noble-elisabeth": {
    name: "Sunniva Brask", title: "Master of glasshouses",
    bg: "#e9b949", halo: "#f6d788", skin: "#f3c9a5", shade: "#dda67c", coat: "#1b7a55", trim: "#f5efdc",
    back: <path d="M28 36C24 52 26 72 22 82H36L38 40ZM72 36C76 52 74 72 78 82H64L62 40Z" fill="#b8472c" />,
    front: (
      <>
        <path d="M31 42C30 20 70 20 69 42 64 34 56 32 50 26 46 34 38 36 31 42Z" fill="#c9562f" />
        <path d="M30 28 38 18 44 26ZM48 22 54 12 58 23ZM60 26 70 20 70 31Z" fill="#1b7a55" />
        <circle cx="46" cy="22" r="3.4" fill="#f5efdc" /><circle cx="62" cy="24" r="3" fill="#f5efdc" />
      </>
    ),
  },
  "noble-francis": {
    name: "Baptiste Orrin", title: "Opera patron",
    bg: "#8c2236", halo: "#b43a4c", skin: "#c98a5e", shade: "#aa6b42", coat: "#17191f", trim: "#f5efdc",
    front: (
      <>
        <path d="M34 28H66V8C60 6 40 6 34 8Z" fill="#17191f" />
        <path d="M34 22H66V28H34Z" fill="#d8503f" />
        <path d="M24 28H76V33H24Z" fill="#17191f" />
        <path d="M38 53C42 49 47 51 50 53 53 51 58 49 62 53 58 57 53 56 50 55 47 56 42 57 38 53Z" fill="#17191f" />
        <circle cx="59" cy="44" r="6.5" fill="none" stroke="#f2c14b" strokeWidth="1.8" />
        <path d="M65 46 68 66" stroke="#f2c14b" strokeWidth="1.2" />
      </>
    ),
  },
  "noble-henry": {
    name: "Wen Tallow", title: "Lantern maker",
    bg: "#2b3346", halo: "#e9a93a", skin: "#f0c79b", shade: "#d6a271", coat: "#c43e33", trim: "#f2c14b",
    back: <circle cx="50" cy="17" r="9" fill="#15171d" />,
    front: (
      <>
        <path d="M31 42C30 20 70 20 69 42 66 34 60 31 50 31S34 34 31 42Z" fill="#15171d" />
        <path d="M34 14 66 22" stroke="#f2c14b" strokeWidth="2.5" />
        <circle cx="67" cy="22" r="3" fill="#e0563f" />
      </>
    ),
  },
  "noble-isabella": {
    name: "Marisol Quay", title: "Admiral, retired",
    bg: "#8fc6d8", halo: "#c5e4ec", skin: "#b9764c", shade: "#975735", coat: "#1f4f96", trim: "#f2c14b",
    back: <path d="M30 34C24 50 28 62 30 68H70C72 62 76 50 70 34Z" fill="#e9e7e0" />,
    front: (
      <>
        <path d="M18 34C28 14 72 14 82 34 70 28 60 32 50 32S30 28 18 34Z" fill="#183a6e" />
        <path d="M18 34C28 28 38 32 50 32S72 28 82 34C70 33 62 37 50 37S30 33 18 34Z" fill="#f2c14b" />
        <circle cx="50" cy="24" r="3.5" fill="#f5efdc" />
        <path d="M26 73H38L36 79H24ZM62 73H74L76 79H64Z" fill="#f2c14b" />
      </>
    ),
  },
  "noble-charles": {
    name: "Corwin Ashgrove", title: "Clockwright",
    bg: "#d9d4c5", halo: "#f3efe3", skin: "#f0c4a0", shade: "#d59f78", coat: "#3b4152", trim: "#c98a2b",
    front: (
      <>
        <path d="M30 40C26 30 30 26 34 28 34 36 34 40 33 46ZM70 40C74 30 70 26 66 28 66 36 66 40 67 46Z" fill="#8f949e" />
        <path d="M34 50C32 70 44 76 50 76S68 70 66 50C62 58 56 55 50 55S38 58 34 50Z" fill="#a4a9b3" />
        <path d="M46 59H54V61H46Z" fill="#b5614d" />
        <path d="M30 33H70V37H30Z" fill="#5a3a20" />
        <circle cx="58" cy="35" r="6" fill="#c98a2b" /><circle cx="58" cy="35" r="3.4" fill="#bfe3e2" />
      </>
    ),
  },
  "noble-macchiavelli": {
    name: "Zahra Lindqvist", title: "Cartographer",
    bg: "#d8683c", halo: "#f09a66", skin: "#a8683f", shade: "#874c2a", coat: "#f0dfb6", trim: "#1b6a78",
    back: <path d="M26 44C22 14 78 14 74 44L78 80H22Z" fill="#1b6a78" />,
    front: (
      <>
        <path d="M31 44C30 22 70 22 69 44 64 34 58 31 50 31S36 34 31 44Z" fill="#2390a1" />
        <path d="M34 60C40 70 60 70 66 60L70 78H30Z" fill="#2390a1" />
        <circle cx="50" cy="27" r="3" fill="#f2c14b" />
      </>
    ),
  },
  "noble-suleiman": {
    name: "Tobias Kestrel", title: "Foundry baron",
    bg: "#4a2a2a", halo: "#d0532f", skin: "#8c5636", shade: "#6d3f24", coat: "#7d8798", trim: "#e8a13a",
    front: (
      <>
        <path d="M30 40C28 18 72 18 70 40 66 30 60 28 50 28S34 30 30 40Z" fill="#c9c6c0" />
        <path d="M36 51C40 47 60 47 64 51V57C60 53 40 53 36 57Z" fill="#c9c6c0" />
        <path d="M38 40H48V42H38ZM52 40H62V42H52Z" fill="#c9c6c0" />
        <path d="M61 36 66 50" stroke="#5a2a1c" strokeWidth="2" />
      </>
    ),
  },
  "noble-mary": {
    name: "Philippa Dunmore", title: "Rose breeder",
    bg: "#bfd9a6", halo: "#e4efcd", skin: "#5f3a28", shade: "#472818", coat: "#a8283a", trim: "#f5efdc",
    back: <circle cx="50" cy="36" r="27" fill="#1d1512" />,
    front: (
      <>
        <path d="M31 40C32 26 68 26 69 40 60 34 40 34 31 40Z" fill="#1d1512" />
        <circle cx="70" cy="26" r="8" fill="#d8434f" />
        <path d="M66 26C68 21 74 22 74 27 72 31 67 30 69 27" fill="none" stroke="#f5b3ae" strokeWidth="1.8" />
        <path d="M76 32 84 34 78 39Z" fill="#1b7a55" />
        <circle cx="32.5" cy="54" r="2.4" fill="#f2c14b" /><circle cx="67.5" cy="54" r="2.4" fill="#f2c14b" />
      </>
    ),
  },
};

const FALLBACK = LOOKS["noble-anne"];

export const patronOf = (id: string): { name: string; title: string } => LOOKS[id] ?? FALLBACK;

export const Portrait = memo(({ id, className }: { id: string; className?: string }) => {
  const look = LOOKS[id] ?? FALLBACK;
  return (
    <svg className={className} viewBox="8 6 84 84" preserveAspectRatio="xMidYMin meet" aria-hidden="true">
      <rect x="-150" y="-60" width="400" height="300" fill={look.bg} />
      <circle cx="50" cy="44" r="38" fill={look.halo} />
      {look.back}
      <path d="M14 130V92C14 78 30 72 50 72S86 78 86 92V200H14Z" fill={look.coat} />
      <path d="M36 73 50 92 64 73 58 71H42Z" fill={look.trim} />
      <path d="M43 58H57V74L50 82 43 74Z" fill={look.shade} />
      <path d="M32 40C32 24 68 24 68 40V46C68 58 58 66 50 66S32 58 32 46Z" fill={look.skin} />
      <path d="M50 28C62 28 68 32 68 40V46C68 58 58 66 50 66 60 58 60 40 50 28Z" fill={look.shade} opacity=".55" />
      <path d="M40.5 45.500H44.500M55.5 45.500H59.5" stroke="#17191f" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M50 46 48.5 53H51.5" stroke={look.shade} strokeWidth="1.6" fill="none" />
      <path d="M46 58.500C48 60 52 60 54 58.5" stroke="#7c2f2a" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      {look.front}
    </svg>
  );
});
Portrait.displayName = "Portrait";
