import { memo, type ReactNode } from "react";
import { level1Cards, level2Cards, level3Cards } from "../data/gameData";
import type { Card } from "../types/game";

type Suit = Card["gem"];

/** Small deterministic generator: a card always gets the same picture. */
const seeded = (seed: number) => {
  let s = (seed * 2654435761) >>> 0 || 1;
  return (min: number, max: number) => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return min + ((s % 10000) / 10000) * (max - min);
  };
};

export const cardSeed = (card: Card): number => {
  const c = card.cost;
  return (
    card.level * 7919 +
    card.points * 1237 +
    card.gem.length * 101 +
    card.gem.charCodeAt(0) * 17 +
    (c.diamond ?? 0) * 3 +
    (c.sapphire ?? 0) * 31 +
    (c.emerald ?? 0) * 211 +
    (c.ruby ?? 0) * 1511 +
    (c.onyx ?? 0) * 10007
  );
};

/** Level, then which of its two motifs. */
type Scene = `${1 | 2 | 3}${"a" | "b"}`;
/** Upper sky, lower sky, sun or moon. */
type Sky = [string, string, string];

const SKIES: Record<Suit, [Sky, Sky, Sky]> = {
  diamond: [["#a9d3df", "#8cc0d0", "#fff6dc"], ["#f1d5c8", "#e6bcb2", "#fff6dc"], ["#c6cbe4", "#a8b0d4", "#ffffff"]],
  sapphire: [["#1d4f9c", "#163d7e", "#ffe3a3"], ["#44439a", "#33327c", "#ffc9a0"], ["#1f7fa3", "#176484", "#fff1c4"]],
  emerald: [["#b9d99a", "#8fc48a", "#fff2b8"], ["#f3dfa0", "#e2c67f", "#fffbe6"], ["#93d3c8", "#70bab1", "#fff2b8"]],
  ruby: [["#f08a4b", "#dd5f3d", "#ffd98a"], ["#f8c777", "#eda757", "#fff3cf"], ["#a8446b", "#872f5a", "#ffc48a"]],
  onyx: [["#31394a", "#252b39", "#ffeab5"], ["#54415f", "#3f304b", "#ffd9b8"], ["#2d4e58", "#213b44", "#f2f4e6"]],
};

type R = ReturnType<typeof seeded>;
const n = (v: number) => Math.round(v * 10) / 10;

/** Jagged mountain with a lit and a shaded face. */
const Peak = ({ x, y, w, base, lit, shade, cap }: { x: number; y: number; w: number; base: number; lit: string; shade: string; cap?: string }) => (
  <>
    <path d={`M${n(x - w)} ${base}L${n(x)} ${n(y)}L${n(x + w)} ${base}Z`} fill={lit} />
    <path d={`M${n(x)} ${n(y)}L${n(x + w)} ${base}H${n(x + w * 0.1)}L${n(x - w * 0.12)} ${n(y + (base - y) * 0.55)}L${n(x + w * 0.08)} ${n(y + (base - y) * 0.3)}Z`} fill={shade} />
    {cap && (
      <path
        d={`M${n(x)} ${n(y)}L${n(x + w * 0.34)} ${n(y + (base - y) * 0.34)}L${n(x + w * 0.1)} ${n(y + (base - y) * 0.27)}L${n(x - w * 0.08)} ${n(y + (base - y) * 0.4)}L${n(x - w * 0.32)} ${n(y + (base - y) * 0.32)}Z`}
        fill={cap}
      />
    )}
  </>
);

const diamond = (scene: Scene, r: R, [high, low, sun]: Sky): ReactNode => (
  <>
    <rect width="120" height="120" fill={high} />
    <path d="M0 0H120V34C84 44 40 22 0 40Z" fill={low} />
    <circle cx={n(r(66, 88))} cy={n(r(22, 34))} r="11" fill={sun} />
    <Peak x={r(14, 30)} y={r(40, 52)} w={40} base={104} lit="#d9edf2" shade="#86b3c4" />
    <Peak x={r(88, 104)} y={r(36, 50)} w={44} base={104} lit="#d9edf2" shade="#86b3c4" />
    <Peak x={60} y={scene[0] === "3" ? 48 : r(26, 34)} w={46} base={112} lit="#ffffff" shade="#6b9fb4" />
    {scene === "1a" && (
      <>
        <path d="M0 98C30 86 84 104 120 90V120H0Z" fill="#f4fbfc" />
        <path d="M46 98V82L54 73H66L74 82V98Z" fill="#3e6373" />
        <path d="M51 98V84L56 78H64L69 84V98Z" fill="#17313d" />
        <path d="M20 100 27 72 33 100ZM30 102 36 84 41 102Z" fill="#7cc4d8" />
        <path d="M27 72 33 100H27ZM36 84 41 102H36Z" fill="#4d9ab2" />
        <path d="M88 102 95 78 102 102Z" fill="#7cc4d8" />
        <path d="M95 78 102 102H95Z" fill="#4d9ab2" />
      </>
    )}
    {scene === "2a" && (
      <>
        <path d="M0 14 120 46" stroke="#2f5564" strokeWidth="1.5" />
        <g transform={`translate(${n(r(34, 46))} 26)`}>
          <path d="M0 -2V7" stroke="#2f5564" strokeWidth="1.5" />
          <rect x="-8" y="7" width="16" height="12" rx="3" fill="#d8503f" />
          <rect x="-5.5" y="9.5" width="11" height="4.5" fill="#fff6dc" />
        </g>
        <path d="M0 96C34 84 86 104 120 88V120H0Z" fill="#f4fbfc" />
        <path d="M44 98V80H78V98Z" fill="#a8553f" />
        <path d="M39 82 61 64 83 82Z" fill="#f4fbfc" />
        <path d="M39 82 61 68 83 82 81 84.5 61 71 41 84.500Z" fill="#2f5564" />
        <path d="M49 86H55V92H49ZM67 86H73V92H67Z" fill="#ffd87a" />
        <path d="M58 98V86H64V98Z" fill="#2f5564" />
      </>
    )}
    {scene === "3a" && (
      <>
        <path d="M34 78H86V92H34Z" fill="#e9f3f5" />
        <path d="M60 78H86V92H60Z" fill="#a9c6d1" />
        <path d="M44 60A16 16 0 0 1 76 60V78H44Z" fill="#d79a3a" />
        <path d="M60 44A16 16 0 0 1 76 60V78H60Z" fill="#a96f1f" />
        <path d="M56 45 63 43 66 78H56Z" fill="#17313d" />
        <path d="M59 58 80 34 83 37 63 62Z" fill="#2f5564" />
        <path d="M38 83H42V92H38ZM47 83H51V92H47ZM69 83H73V92H69ZM78 83H82V92H78Z" fill="#17313d" />
        <path d="M0 100C30 82 92 86 120 98V120H0Z" fill="#f4fbfc" />
      </>
    )}
    {scene === "1b" && (
      <>
        <path d="M0 96C34 84 86 104 120 88V120H0Z" fill="#f4fbfc" />
        <path d="M50 104 42 70 54 44 68 66 66 104Z" fill="#a5dbe8" />
        <path d="M54 44 68 66 66 104H56Z" fill="#4d9ab2" />
        <path d="M30 104 22 82 32 66 42 84 44 104Z" fill="#c9edf4" />
        <path d="M32 66 42 84 44 104H35Z" fill="#6bb3c8" />
        <path d="M70 104 74 80 86 62 94 82 88 104Z" fill="#c9edf4" />
        <path d="M86 62 94 82 88 104H82Z" fill="#6bb3c8" />
      </>
    )}
    {scene === "2b" && (
      <>
        <path d="M0 92C34 82 86 100 120 86V120H0Z" fill="#f4fbfc" />
        <path d="M30 100A30 34 0 0 1 90 100Z" fill="#ffffff" />
        <path d="M60 66A30 34 0 0 1 90 100H68Z" fill="#b5d5e0" />
        <path d="M34 86H86M40 76H80M60 66V76M48 76V86M72 76V86M40 86V98M80 86V98" stroke="#86b3c4" strokeWidth="1.5" />
        <path d="M48 100V92A11 11 0 0 1 70 92V100Z" fill="#2f5564" />
        <path d="M53 100V93A6 6 0 0 1 65 93V100Z" fill="#ffd87a" />
        <path d="M96 100V58" stroke="#2f5564" strokeWidth="2" />
        <path d="M97 58 112 63 97 69Z" fill="#d8503f" />
      </>
    )}
    {scene === "3b" && (
      <>
        <path d="M22 104 30 72 44 64H78L92 74 100 104Z" fill="#7ba8ba" />
        <path d="M78 64 92 74 100 104H76Z" fill="#4d7b8f" />
        <path d="M34 70V48H50V70ZM54 66V30H70V66ZM74 70V52H88V74Z" fill="#f4ecd9" />
        <path d="M43 48H50V70H43ZM62 30H70V66H62ZM82 52H88V74H82Z" fill="#c5baa2" />
        <path d="M31 48 42 36 53 48ZM51 30 62 14 73 30ZM71 52 81 41 91 52Z" fill="#d79a3a" />
        <path d="M38 54H42V60H38ZM59 38H63V45H59ZM59 51H63V58H59ZM78 58H82V64H78Z" fill="#2f5564" />
        <path d="M0 102C30 88 90 92 120 100V120H0Z" fill="#f4fbfc" />
      </>
    )}
    <path d="M0 110C40 100 80 116 120 104V120H0Z" fill="#c4e0e8" />
  </>
);

const Waves = ({ y, fill }: { y: number; fill: string }) => (
  <path d={`M0 ${y}Q10 ${y - 5} 20 ${y}T40 ${y}T60 ${y}T80 ${y}T100 ${y}T120 ${y}V120H0Z`} fill={fill} />
);

const sapphire = (scene: Scene, r: R, [high, low, sun]: Sky): ReactNode => (
  <>
    <rect width="120" height="120" fill={high} />
    <path d="M0 0H120V26C90 34 40 16 0 28Z" fill={low} />
    <circle cx={n(r(24, 40))} cy={n(r(24, 34))} r="10" fill={sun} />
    <path d={`M0 66 18 58 40 64 ${n(r(60, 90))} 54 120 64V84H0Z`} fill="#2f6dc4" />
    <Waves y={76} fill="#3f8be0" />
    {scene === "1a" && (
      <>
        <path d="M70 92C70 66 76 50 84 46 94 44 98 60 104 92Z" fill="#12305f" />
        <path d="M70 92C70 66 76 50 84 46 84 60 80 76 82 92Z" fill="#4a72b5" />
        <path d="M14 90C14 76 18 66 24 66 32 66 34 80 36 90Z" fill="#12305f" />
        <path d="M14 90C14 76 18 66 24 66 22 76 22 84 23 90Z" fill="#4a72b5" />
        <Waves y={86} fill="#2669bd" />
        <path d="M44 86H68L63 95H49Z" fill="#e5703f" />
        <path d="M56 85V62L69 81H56Z" fill="#fff3d6" />
        <path d="M54 85V67L46 81H54Z" fill="#ffd28a" />
      </>
    )}
    {scene === "2a" && (
      <>
        <path d="M66 58 0 40V52Z" fill="#ffe3a3" opacity=".45" />
        <path d="M44 94C50 78 60 76 70 76 84 76 92 84 98 94Z" fill="#12305f" />
        <path d="M61 78 64 46H76L79 78Z" fill="#f7f1e2" />
        <path d="M63 58H77.200L77.8 66H62.200Z" fill="#dd4b3e" />
        <path d="M70 46H76L79 78H70Z" fill="#12305f" opacity=".25" />
        <path d="M62 46V44H78V46Z" fill="#12305f" />
        <rect x="65" y="36" width="10" height="8" fill="#ffd05a" />
        <path d="M63 36 70 28 77 36Z" fill="#dd4b3e" />
        <path d="M82 78V70L88 65 94 70V80Z" fill="#f7f1e2" />
      </>
    )}
    {scene === "3a" && (
      <>
        <path d="M0 56H120V63H0Z" fill="#f2e3c0" />
        <path d="M0 63H120V92H108V78A9 9 0 0 0 90 78V92H78V78A9 9 0 0 0 60 78V92H48V78A9 9 0 0 0 30 78V92H18V78A9 9 0 0 0 0 78Z" fill="#d6bb8a" />
        <path d="M0 63H120V66H0Z" fill="#a98a58" />
        <path d="M22 56V36L30 26 38 36V56ZM80 56V30L89 18 98 30V56Z" fill="#f2e3c0" />
        <path d="M30 26 38 36V56H30ZM89 18 98 30V56H89Z" fill="#c7a873" />
        <path d="M22 36 30 26 38 36ZM80 30 89 18 98 30Z" fill="#dd6a3e" />
        <path d="M46 56V44H56V38H66V56Z" fill="#e6d2a6" />
        <path d="M27 42H33V48H27ZM86 38H92V45H86ZM59 44H63V49H59Z" fill="#173a72" />
      </>
    )}
    {scene === "1b" && (
      <>
        <path d="M60 94C54 78 56 70 58 64 46 66 36 58 34 46 46 46 56 50 61 60 66 50 78 44 90 46 88 60 76 68 65 65 66 74 68 82 74 94Z" fill="#12305f" />
        <path d="M34 46C46 46 56 50 61 60 60 70 64 82 68 94H60C54 78 56 70 58 64 46 66 36 58 34 46Z" fill="#5d8bd0" />
        <Waves y={88} fill="#2669bd" />
        <path d="M98 92 101 76H107L110 92Z" fill="#e5703f" />
        <path d="M100 82H108L109 87H99Z" fill="#fff3d6" />
      </>
    )}
    {scene === "2b" && (
      <>
        <path d="M34 104V78M50 104V78M72 104V78M88 104V78" stroke="#4a2f25" strokeWidth="3.5" />
        <path d="M26 74H98V80H26Z" fill="#8a5a3c" />
        <path d="M36 74V54H78V74Z" fill="#f7f1e2" />
        <path d="M60 54H78V74H60Z" fill="#c9bfa6" />
        <path d="M30 56 46 36H70L84 56Z" fill="#e5703f" />
        <path d="M46 36H70L84 56H62Z" fill="#a8452c" />
        <path d="M44 74V62H52V74ZM65 60H72V67H65Z" fill="#12305f" />
        <path d="M90 74V62M90 63H97" stroke="#4a2f25" strokeWidth="2" />
        <path d="M94 63H100V70H94Z" fill="#ffd05a" />
      </>
    )}
    {scene === "3b" && (
      <>
        <path d="M44 84V28M64 84V18M84 84V32" stroke="#4a2f25" strokeWidth="2.5" />
        <path d="M46 32C58 38 58 48 46 54ZM66 22C82 30 82 44 66 50ZM86 36C98 42 98 52 86 58ZM46 57C62 62 62 74 46 78ZM66 53C86 60 86 72 66 78ZM86 61C100 66 100 74 86 78Z" fill="#fff3d6" />
        <path d="M46 57C62 62 62 74 46 78 52 70 52 64 46 57ZM66 53C86 60 86 72 66 78 74 68 74 62 66 53ZM66 22C82 30 82 44 66 50 74 40 74 32 66 22Z" fill="#d9bd8d" />
        <path d="M64 18 54 21 64 25Z" fill="#dd4b3e" />
        <path d="M22 78 38 82H100L110 76 100 100H36Z" fill="#8a4a30" />
        <path d="M22 78 38 82H100L110 76 108 82 100 87H34Z" fill="#ffd05a" />
      </>
    )}
    <Waves y={96} fill="#1f5cab" />
    <Waves y={107} fill="#143f80" />
  </>
);

const Pine = ({ x, y, h, fill }: { x: number; y: number; h: number; fill: string }) => (
  <path
    d={`M${n(x)} ${n(y - h)}L${n(x + h * 0.24)} ${n(y - h * 0.55)}H${n(x + h * 0.12)}L${n(x + h * 0.34)} ${n(y - h * 0.15)}H${n(x + 1.5)}V${n(y)}H${n(x - 1.5)}V${n(y - h * 0.15)}H${n(x - h * 0.34)}L${n(x - h * 0.12)} ${n(y - h * 0.55)}H${n(x - h * 0.24)}Z`}
    fill={fill}
  />
);

const emerald = (scene: Scene, r: R, [high, low, sun]: Sky): ReactNode => (
  <>
    <rect width="120" height="120" fill={high} />
    <path d="M0 0H120V30C80 40 50 18 0 34Z" fill={low} />
    <circle cx={n(r(76, 94))} cy={n(r(24, 34))} r="11" fill={sun} />
    <path d={`M0 62C20 ${n(r(36, 48))} 44 44 62 60 82 ${n(r(36, 50))} 104 46 120 58V120H0Z`} fill="#58a678" />
    <path d="M0 78C30 62 60 84 120 66V120H0Z" fill="#2c8359" />
    {scene === "1a" && (
      <>
        <Pine x={18} y={92} h={r(34, 42)} fill="#12573a" />
        <Pine x={100} y={90} h={r(38, 48)} fill="#12573a" />
        <path d="M34 100C34 74 46 62 60 62 76 62 88 76 88 100Z" fill="#6f7f5a" />
        <path d="M60 62C76 62 88 76 88 100H74C74 84 70 70 60 62Z" fill="#4c5a3e" />
        <path d="M46 100C46 84 52 76 61 76 70 76 76 86 76 100Z" fill="#0c3021" />
        <path d="M54 100 57 88 61 100ZM62 100 66 91 70 100Z" fill="#74e0ab" />
      </>
    )}
    {scene === "2a" && (
      <>
        <Pine x={14} y={90} h={r(38, 46)} fill="#12573a" />
        <Pine x={104} y={88} h={r(30, 40)} fill="#12573a" />
        <path d="M46 94V66H84V94Z" fill="#f3e6c2" />
        <path d="M68 66H84V94H68Z" fill="#cdb98a" />
        <path d="M40 68 58 48H76L90 68Z" fill="#b5482f" />
        <path d="M58 48H76L90 68H70Z" fill="#8c3321" />
        <path d="M71 74H78V82H71ZM58 74H64V81H58Z" fill="#1d4f38" />
        <circle cx="42" cy="84" r="14" fill="none" stroke="#5a3a20" strokeWidth="3" />
        <path d="M42 70V98M28 84H56M32 74 52 94M52 74 32 94" stroke="#5a3a20" strokeWidth="2" />
        <path d="M0 98C20 92 50 102 120 96V120H0Z" fill="#7cc7c0" />
      </>
    )}
    {scene === "3a" && (
      <>
        <path d="M22 96V74H98V96Z" fill="#f3ead0" />
        <path d="M60 74H98V96H60Z" fill="#c9bd96" />
        <path d="M38 74V58A22 24 0 0 1 82 58V74Z" fill="#d3f0df" />
        <path d="M60 34A22 24 0 0 1 82 58V74H60Z" fill="#8fcfae" />
        <path d="M60 34V74M49 39C45 50 45 62 45 74M71 39C75 50 75 62 75 74M38 60H82" stroke="#1d5b40" strokeWidth="1.6" fill="none" />
        <path d="M59 26H61V35H59Z" fill="#1d5b40" />
        <path d="M61 26 70 29 61 32Z" fill="#e0563f" />
        <path d="M22 74A8 9 0 0 1 38 74ZM82 74A8 9 0 0 1 98 74Z" fill="#a9dfc2" />
        <path d="M28 96V82A3 3 0 0 1 34 82V96ZM42 96V82A3 3 0 0 1 48 82V96ZM56 96V82A4 4 0 0 1 64 82V96ZM72 96V82A3 3 0 0 1 78 82V96ZM86 96V82A3 3 0 0 1 92 82V96Z" fill="#1d5b40" />
      </>
    )}
    {scene === "1b" && (
      <>
        <Pine x={106} y={88} h={r(30, 40)} fill="#12573a" />
        <path d="M22 100V70L30 62 38 70V100ZM80 100V66L90 60 98 68V100ZM50 100V78L58 72 68 78V100Z" fill="#c3c9ac" />
        <path d="M30 62 38 70V100H31ZM90 60 98 68V100H90ZM58 72 68 78V100H60Z" fill="#7d8a6c" />
        <path d="M14 66 20 54 46 50 50 62Z" fill="#dfe3c8" />
        <path d="M18 64 50 58V63L14 68Z" fill="#7d8a6c" />
        <path d="M24 84 30 80 34 86M84 82 91 76" stroke="#58a678" strokeWidth="2" fill="none" />
      </>
    )}
    {scene === "2b" && (
      <>
        <path d="M54 102C58 84 56 70 50 58L60 64 66 50 70 64 82 56C74 70 72 86 78 102Z" fill="#5a3a20" />
        <path d="M66 50 70 64 82 56C74 70 72 86 78 102H68Z" fill="#3c2614" />
        <path d="M26 52A20 18 0 0 1 58 30 22 20 0 0 1 98 44 16 14 0 0 1 92 66H36A14 12 0 0 1 26 52Z" fill="#12573a" />
        <path d="M58 30A22 20 0 0 1 98 44 16 14 0 0 1 92 66H74C84 54 78 38 58 30Z" fill="#0c3f2a" />
        <path d="M46 74V54H76V74Z" fill="#f3e6c2" />
        <path d="M62 54H76V74H62Z" fill="#cdb98a" />
        <path d="M41 56 61 42 81 56Z" fill="#b5482f" />
        <path d="M38 74H84V78H38Z" fill="#8a5a3c" />
        <path d="M51 60H57V67H51ZM66 61H72V74H66Z" fill="#1d4f38" />
        <path d="M44 78V102M49 78V102M44 84H49M44 90H49M44 96H49" stroke="#8a5a3c" strokeWidth="1.6" />
      </>
    )}
    {scene === "3b" && (
      <>
        <path d="M14 104V86H106V104Z" fill="#f3ead0" />
        <path d="M26 86V68H94V86Z" fill="#e6dab5" />
        <path d="M38 68V51H82V68Z" fill="#f3ead0" />
        <path d="M62 86H106V104H62ZM62 68H94V86H62ZM62 51H82V68H62Z" fill="#b9ac83" opacity=".75" />
        <path d="M50 51V38H70V51Z" fill="#dd6a3e" />
        <path d="M46 39 60 26 74 39Z" fill="#8c3321" />
        <path d="M14 86C18 78 26 80 28 86ZM92 86C94 78 102 78 106 86ZM26 68C30 60 38 62 40 68ZM80 68C84 60 92 62 94 68ZM38 51C40 44 47 45 49 51ZM71 51C73 45 80 44 82 51Z" fill="#17694a" />
        <path d="M55 104V44H65V104Z" fill="#8fe0d8" />
        <path d="M60 104V44H65V104Z" fill="#54b5b0" />
        <path d="M22 104V95A4 4 0 0 1 30 95V104ZM38 104V95A4 4 0 0 1 46 95V104ZM74 104V95A4 4 0 0 1 82 95V104ZM90 104V95A4 4 0 0 1 98 95V104Z" fill="#1d5b40" />
      </>
    )}
    <path d="M0 102C36 90 76 110 120 98V120H0Z" fill="#17694a" />
    <path d="M0 112C40 104 84 118 120 108V120H0Z" fill="#0f4a33" />
  </>
);

const Mesa = ({ x, y, w, base, lit, shade }: { x: number; y: number; w: number; base: number; lit: string; shade: string }) => (
  <>
    <path d={`M${n(x - w * 1.25)} ${base}L${n(x - w)} ${n(y + 14)}L${n(x - w * 0.8)} ${n(y)}H${n(x + w * 0.8)}L${n(x + w)} ${n(y + 14)}L${n(x + w * 1.25)} ${base}Z`} fill={lit} />
    <path d={`M${n(x + w * 0.2)} ${n(y)}H${n(x + w * 0.8)}L${n(x + w)} ${n(y + 14)}L${n(x + w * 1.25)} ${base}H${n(x + w * 0.35)}Z`} fill={shade} />
    <path d={`M${n(x - w)} ${n(y + 14)}H${n(x + w)}L${n(x + w * 1.05)} ${n(y + 18)}H${n(x - w * 1.05)}Z`} fill={shade} opacity=".6" />
  </>
);

const ruby = (scene: Scene, r: R, [high, low, sun]: Sky): ReactNode => (
  <>
    <rect width="120" height="120" fill={high} />
    <path d="M0 0H120V28C84 40 46 16 0 32Z" fill={low} />
    <circle cx={n(r(38, 80))} cy={n(r(28, 40))} r="14" fill={sun} />
    <Mesa x={r(8, 22)} y={r(48, 58)} w={20} base={100} lit="#d75a40" shade="#a93432" />
    <Mesa x={r(98, 112)} y={r(42, 54)} w={22} base={100} lit="#d75a40" shade="#a93432" />
    {scene === "1a" && (
      <>
        <path d="M22 104 32 62 48 54H74L90 66 100 104Z" fill="#b93a38" />
        <path d="M74 54 90 66 100 104H78Z" fill="#7f1f2a" />
        <path d="M46 104V80L53 72H67L74 80V104Z" fill="#6a3a24" />
        <path d="M50 104V82L55 76H65L70 82V104Z" fill="#2f0d14" />
        <path d="M30 108 54 98M90 108 66 98" stroke="#4a1820" strokeWidth="2" />
        <path d="M50 92H70L67 102H53Z" fill="#5b6472" />
        <path d="M52 92 56 86 60 91 64 84 68 92Z" fill="#ff8d86" />
        <circle cx="55" cy="103" r="2.5" fill="#1d1f26" />
        <circle cx="65" cy="103" r="2.5" fill="#1d1f26" />
      </>
    )}
    {scene === "2a" && (
      <>
        <path d={`M72 44C${n(r(64, 80))} 34 84 28 76 16 88 22 94 34 80 44Z`} fill="#ffe7c4" opacity=".75" />
        <path d="M20 100V76H50V100Z" fill="#f5c08a" />
        <path d="M38 76H50V100H38Z" fill="#cc8552" />
        <path d="M54 100C54 72 60 58 70 46H82C92 58 98 72 98 100Z" fill="#c4533a" />
        <path d="M76 46H82C92 58 98 72 98 100H84C84 76 82 60 76 46Z" fill="#8c2a2b" />
        <path d="M66 100V88A8 8 0 0 1 82 88V100Z" fill="#ffd05a" />
        <path d="M69.5 100V90A4.5 5 0 0 1 78.5 90V100Z" fill="#7f1f2a" />
        <path d="M26 84H32V90H26ZM42 84H46V90H42Z" fill="#7f1f2a" />
        <path d="M18 76H52V73H18Z" fill="#fbe0b5" />
      </>
    )}
    {scene === "3a" && (
      <>
        <path d="M14 106 20 50 36 38H84L100 50 106 106Z" fill="#c4463b" />
        <path d="M84 38 100 50 106 106H92Z" fill="#7f1f2a" />
        <path d="M34 60H86V56L60 42 34 56Z" fill="#ffd2a0" />
        <path d="M60 42 86 56V60H60Z" fill="#e29a68" />
        <path d="M34 60H86V64H34Z" fill="#8c2a2b" />
        <path d="M37 64H43V96H37ZM49 64H54V96H49ZM66 64H71V96H66ZM77 64H83V96H77Z" fill="#ffd2a0" />
        <path d="M43 64H49V96H43ZM71 64H77V96H71Z" fill="#5a1420" />
        <path d="M54 96V74A6 6 0 0 1 66 74V96Z" fill="#2f0d14" />
        <path d="M54 64H66V72A6 6 0 0 0 54 72Z" fill="#c4463b" />
        <path d="M30 96H90V100H30ZM26 100H94V105H26Z" fill="#ffd2a0" />
      </>
    )}
    {scene === "1b" && (
      <>
        <path d="M18 106C16 70 26 40 58 38 92 36 104 66 104 106H84C84 78 78 60 58 60 42 60 36 80 38 106Z" fill="#c94b3c" />
        <path d="M58 38C92 36 104 66 104 106H84C84 78 78 60 58 60 72 56 74 44 58 38Z" fill="#7f1f2a" />
        <path d="M22 78 36 82M88 66 100 74M30 56 42 64" stroke="#a93432" strokeWidth="2.5" />
        <path d="M58 104V78A3.5 3.5 0 0 1 65 78V104ZM50 82A3 3 0 0 1 55 82V90H58V94H50ZM68 86H71V78A3 3 0 0 1 76 78V92H65V86Z" fill="#2f7a55" />
      </>
    )}
    {scene === "2b" && (
      <>
        <path d="M8 104 28 66 48 104Z" fill="#ffe0b0" />
        <path d="M28 66 48 104H32Z" fill="#d79a68" />
        <path d="M22 104 28 84 34 104Z" fill="#7f1f2a" />
        <path d="M40 106 72 46 106 106Z" fill="#c4463b" />
        <path d="M72 46 106 106H80Z" fill="#7f1f2a" />
        <path d="M62 65 72 46 82 64 76 70 72 65 67 71Z" fill="#ffd2a0" />
        <path d="M62 106 72 78 82 106Z" fill="#2f0d14" />
        <path d="M69 106 72 94 75 106Z" fill="#ffd05a" />
        <path d="M72 46V34" stroke="#5a1420" strokeWidth="2" />
        <path d="M73 34 86 38 73 42Z" fill="#ffd05a" />
      </>
    )}
    {scene === "3b" && (
      <>
        <path d="M10 106V72H110V106Z" fill="#e29a68" />
        <path d="M66 72H110V106H66Z" fill="#b96a48" />
        <path d="M10 72V67H17V72H24V67H31V72H38V67H45V72H52V67H59V72H66V67H73V72H80V67H87V72H94V67H101V72H110V76H10Z" fill="#ffd2a0" />
        <path d="M16 106V54H34V106ZM86 106V54H104V106Z" fill="#ffd2a0" />
        <path d="M26 54H34V106H26ZM96 54H104V106H96Z" fill="#b96a48" />
        <path d="M13 54 25 38 37 54ZM83 54 95 38 107 54Z" fill="#8c2a2b" />
        <path d="M46 72V46H74V72Z" fill="#f5c08a" />
        <path d="M60 46H74V72H60Z" fill="#b96a48" />
        <path d="M44 46A16 20 0 0 1 76 46Z" fill="#c4463b" />
        <path d="M60 26A16 20 0 0 1 76 46H64Z" fill="#7f1f2a" />
        <path d="M60 26V17" stroke="#ffd05a" strokeWidth="2.5" />
        <path d="M50 106V88A10 10 0 0 1 70 88V106Z" fill="#2f0d14" />
        <path d="M22 62H27V70H22ZM92 62H97V70H92ZM51 53H56V61H51ZM64 53H69V61H64Z" fill="#5a1420" />
      </>
    )}
    <path d="M0 106C30 96 70 112 120 100V120H0Z" fill="#8f2430" />
    <path d="M0 114C40 106 90 120 120 110V120H0Z" fill="#5e1521" />
  </>
);

const onyx = (scene: Scene, r: R, [high, low, sun]: Sky): ReactNode => {
  const stars = Array.from({ length: 9 }, () => [n(r(4, 116)), n(r(4, 44))]);
  return (
    <>
      <rect width="120" height="120" fill={high} />
      <path d="M0 0H120V32C82 44 44 20 0 36Z" fill={low} />
      {scene !== "1a" && stars.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".9" fill="#fff4cf" />)}
      {scene === "1a" && (
        <>
          <path d="M0 0H120V120H0Z" fill="#1b202b" />
          <path d="M12 120C6 74 26 26 62 26 98 26 116 72 108 120Z" fill="#475063" />
          <path d="M28 120C26 82 40 46 62 46 84 46 96 82 92 120Z" fill="#6a7489" />
          <path d={`M36 0 ${n(r(38, 44))} 40 48 0ZM70 0 ${n(r(74, 80))} 34 84 0ZM92 0 98 22 104 0ZM14 0 20 26 28 0Z`} fill="#10141c" />
          <circle cx="62" cy="76" r="17" fill="#ffcf66" opacity=".28" />
          <path d="M57 68H67L69 84H55Z" fill="#ffcf66" />
          <path d="M55 84H69V88H55ZM57 64H67V68H57Z" fill="#10141c" />
          <path d="M62 58V64" stroke="#10141c" strokeWidth="2" />
          <path d="M26 104 34 80 42 104ZM80 104 90 74 98 104Z" fill="#232935" />
        </>
      )}
      {scene === "2a" && (
        <>
          <path d="M0 70 30 56 64 66 96 52 120 64V120H0Z" fill="#475063" />
          <path d={`M44 34C${n(r(34, 42))} 26 52 20 44 8 58 14 60 26 52 34Z`} fill="#8d97a8" opacity=".6" />
          <path d="M42 36H54V98H42Z" fill="#b5553f" />
          <path d="M48 36H54V98H48Z" fill="#7c3429" />
          <path d="M40 34H56V38H40ZM42 46H54V49H42Z" fill="#e8d9b8" />
          <path d="M54 98V72L68 62V72L82 62V72L96 62V98Z" fill="#141821" />
          <path d="M20 98V74H42V98Z" fill="#232935" />
          <path d="M60 80H67V88H60ZM72 80H79V88H72ZM84 80H91V88H84ZM25 80H31V86H25Z" fill="#ffcf66" />
        </>
      )}
      {scene === "3a" && (
        <>
          <circle cx={n(r(24, 34))} cy="26" r="9" fill={sun} />
          <path d="M0 100V70H14V60H28V74H40V100ZM80 100V68H92V56H104V72H120V100Z" fill="#475063" />
          <path d="M48 100V42H74V100Z" fill="#c8b98f" />
          <path d="M61 42H74V100H61Z" fill="#8c7d59" />
          <path d="M46 42 61 16 76 42Z" fill="#141821" />
          <circle cx="61" cy="54" r="8.5" fill="#fff4cf" />
          <path d="M61 48V54L65 57" stroke="#141821" strokeWidth="1.8" fill="none" />
          <path d="M26 100V78H48V100ZM74 100V76H98V100Z" fill="#141821" />
          <path d="M31 83H35V88H31ZM39 83H43V88H39ZM79 82H83V87H79ZM88 82H92V87H88ZM5 76H9V80H5ZM18 66H22V70H18ZM96 62H100V66H96ZM110 78H114V82H110ZM57 72H65V84H57Z" fill="#ffcf66" />
        </>
      )}
      {scene === "1b" && (
        <>
          <circle cx={n(r(24, 40))} cy="28" r="9" fill={sun} />
          <path d="M0 78 34 60 62 74 92 56 120 72V120H0Z" fill="#475063" />
          <path d="M8 104 34 74 60 104Z" fill="#141821" />
          <path d="M34 74 60 104H40Z" fill="#6a7489" />
          <path d="M66 104 78 48H84L98 104M71 80H92M74 64H88M71 80 88 64M69 92 92 80" stroke="#ffcf66" strokeWidth="2.6" fill="none" />
          <path d="M81 48 40 38M81 48 100 54" stroke="#ffcf66" strokeWidth="3" />
          <path d="M44 39V58" stroke="#c8d0dc" strokeWidth="1.4" />
          <path d="M37 58H51L48 68H40Z" fill="#b5553f" />
          <path d="M96 50H106V60H96Z" fill="#8d97a8" />
        </>
      )}
      {scene === "2b" && (
        <>
          <circle cx={n(r(84, 98))} cy="26" r="8" fill={sun} />
          <path d="M0 74 30 58 66 70 96 54 120 66V120H0Z" fill="#475063" />
          <path d="M0 68H120V75H0Z" fill="#c8b98f" />
          <path d="M0 75H120V104H110V90A10 10 0 0 0 90 90V104H80V90A10 10 0 0 0 60 90V104H50V90A10 10 0 0 0 30 90V104H20V90A10 10 0 0 0 0 90Z" fill="#8c7d59" />
          <path d="M18 66V52H40V66ZM44 66V54H64V66Z" fill="#b5553f" />
          <path d="M44 60H64V66H44ZM18 60H40V66H18Z" fill="#7c3429" />
          <path d="M68 66V46H78V54H94L98 66Z" fill="#141821" />
          <path d="M88 54V44H93V54Z" fill="#141821" />
          <path d="M90 42C84 38 90 32 80 32 72 32 66 26 56 30 62 38 80 40 90 42Z" fill="#8d97a8" opacity=".75" />
          <path d="M22 55H27V59H22ZM31 55H36V59H31ZM48 56H53V60H48ZM56 56H61V60H56ZM70 49H75V54H70Z" fill="#ffcf66" />
          <circle cx="75" cy="66" r="3" fill="#6a7489" />
          <circle cx="86" cy="66" r="3" fill="#6a7489" />
        </>
      )}
      {scene === "3b" && (
        <>
          <circle cx={n(r(54, 66))} cy="30" r="10" fill={sun} />
          <path d="M0 92V70H8V62H18V76H28V92ZM92 92V72H102V60H112V74H120V92Z" fill="#475063" />
          <path d="M6 74H10V78H6ZM20 80H24V84H20ZM104 66H108V70H104ZM98 78H102V82H98Z" fill="#ffcf66" />
          <path d="M28 104V34H40V104ZM80 104V34H92V104Z" fill="#c8b98f" />
          <path d="M35 34H40V104H35ZM87 34H92V104H87Z" fill="#8c7d59" />
          <path d="M26 34 34 22 42 34ZM78 34 86 22 94 34Z" fill="#b5553f" />
          <path d="M0 74Q20 66 34 38Q60 96 86 38Q100 66 120 74" stroke="#e8d9b8" strokeWidth="2" fill="none" />
          <path d="M12 70V86M22 60V86M46 60V86M60 68V86M74 60V86M98 60V86M108 70V86" stroke="#e8d9b8" strokeWidth="1" />
          <path d="M0 84H120V91H0Z" fill="#141821" />
          <path d="M10 87H14M26 87H30M44 87H48M58 87H62M72 87H76M94 87H98M108 87H112" stroke="#ffcf66" strokeWidth="2.4" />
        </>
      )}
      <path d="M0 100C36 92 80 106 120 96V120H0Z" fill="#1b202b" />
      <path d="M0 112C40 104 84 118 120 108V120H0Z" fill="#10131a" />
    </>
  );
};

const SCENES: Record<Suit, (scene: Scene, r: R, sky: Sky) => ReactNode> = { diamond, sapphire, emerald, ruby, onyx };

/** Deals the looks out in turn within each suit and level, so repeats are rare. */
const LOOKS = new Map<number, number>(
  [level1Cards, level2Cards, level3Cards].flatMap((deck) =>
    deck.map((card, index) => [cardSeed(card), deck.slice(0, index).filter((other) => other.gem === card.gem).length] as const),
  ),
);

/**
 * An original poster landscape: the suit sets the place, the level what stands
 * in it. Two motifs, three skies, two directions and two framings make cards of
 * one suit and level look like different places. `compact` keeps the building in
 * view where the picture is much wider than it is tall.
 */
export const CardScene = memo(({ card, className, compact }: { card: Card; className?: string; compact?: boolean }) => {
  const seed = cardSeed(card);
  const look = LOOKS.get(seed) ?? seed % 12;
  const flip = look % 4 < 2 ? 1 : -1;
  const scene: Scene = `${card.level}${look % 2 === 0 ? "a" : "b"}`;
  const sky = SKIES[card.gem][look % 3];
  const zoom = !compact && look % 4 > 1 ? 1.14 : 1;
  return (
    <svg className={className} viewBox="0 0 120 120" preserveAspectRatio={`xMidY${compact ? "Mid" : "Max"} slice`} aria-hidden="true">
      <g transform={`translate(60 120) scale(${flip * zoom} ${zoom}) translate(-60 -120)`}>{SCENES[card.gem](scene, seeded(seed), sky)}</g>
    </svg>
  );
});
CardScene.displayName = "CardScene";

const BACK: Record<1 | 2 | 3, [string, string, string]> = {
  1: ["#a5522f", "#c4713f", "#f3c795"],
  2: ["#2c6470", "#3f8290", "#bfe3e2"],
  3: ["#7a5a14", "#a8822a", "#ffe09a"],
};

/** Deck backs: strata lines and one, two or three peaks for the level. */
export const CardBackArt = memo(({ level, className }: { level: 1 | 2 | 3; className?: string }) => {
  const [base, band, line] = BACK[level];
  const peaks = level === 1 ? [60] : level === 2 ? [44, 76] : [30, 60, 90];
  return (
    <svg className={className} viewBox="0 0 120 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="120" height="160" fill={base} />
      {[8, 34, 112, 138].map((y, i) => (
        <path key={y} d={`M0 ${y}C30 ${y - 9} 50 ${y + 11} 80 ${y}S110 ${y - 4} 120 ${y + 2}V${y + 13}C100 ${y + 8} 90 ${y + 20} 62 ${y + 12}S20 ${y + 6} 0 ${y + 14}Z`} fill={band} opacity={i % 2 ? 1 : 0.7} />
      ))}
      <path d={peaks.map((x) => `M${x - 17} 94 ${x} 64 ${x + 17} 94Z`).join("")} fill={line} />
      <path d={peaks.map((x) => `M${x} 64 ${x + 17} 94H${x + 3}L${x - 3} 80Z`).join("")} fill={base} opacity=".45" />
    </svg>
  );
});
CardBackArt.displayName = "CardBackArt";
