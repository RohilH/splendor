import { memo, type ReactNode } from "react";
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

const diamond = (level: number, r: R): ReactNode => (
  <>
    <rect width="120" height="120" fill="#a9d3df" />
    <path d="M0 0H120V34C84 44 40 22 0 40Z" fill="#8cc0d0" />
    <circle cx={n(r(66, 88))} cy={n(r(22, 34))} r="11" fill="#fff6dc" />
    <Peak x={r(14, 30)} y={r(40, 52)} w={40} base={104} lit="#d9edf2" shade="#86b3c4" />
    <Peak x={r(88, 104)} y={r(36, 50)} w={44} base={104} lit="#d9edf2" shade="#86b3c4" />
    <Peak x={60} y={level === 3 ? 48 : r(26, 34)} w={46} base={112} lit="#ffffff" shade="#6b9fb4" />
    {level === 1 && (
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
    {level === 2 && (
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
    {level === 3 && (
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
    <path d="M0 110C40 100 80 116 120 104V120H0Z" fill="#c4e0e8" />
  </>
);

const Waves = ({ y, fill }: { y: number; fill: string }) => (
  <path d={`M0 ${y}Q10 ${y - 5} 20 ${y}T40 ${y}T60 ${y}T80 ${y}T100 ${y}T120 ${y}V120H0Z`} fill={fill} />
);

const sapphire = (level: number, r: R): ReactNode => (
  <>
    <rect width="120" height="120" fill="#1d4f9c" />
    <path d="M0 0H120V26C90 34 40 16 0 28Z" fill="#163d7e" />
    <circle cx={n(r(24, 40))} cy={n(r(24, 34))} r="10" fill="#ffe3a3" />
    <path d={`M0 66 18 58 40 64 ${n(r(60, 90))} 54 120 64V84H0Z`} fill="#2f6dc4" />
    <Waves y={76} fill="#3f8be0" />
    {level === 1 && (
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
    {level === 2 && (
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
    {level === 3 && (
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

const emerald = (level: number, r: R): ReactNode => (
  <>
    <rect width="120" height="120" fill="#b9d99a" />
    <path d="M0 0H120V30C80 40 50 18 0 34Z" fill="#8fc48a" />
    <circle cx={n(r(76, 94))} cy={n(r(24, 34))} r="11" fill="#fff2b8" />
    <path d={`M0 62C20 ${n(r(36, 48))} 44 44 62 60 82 ${n(r(36, 50))} 104 46 120 58V120H0Z`} fill="#58a678" />
    <path d="M0 78C30 62 60 84 120 66V120H0Z" fill="#2c8359" />
    {level === 1 && (
      <>
        <Pine x={18} y={92} h={r(34, 42)} fill="#12573a" />
        <Pine x={100} y={90} h={r(38, 48)} fill="#12573a" />
        <path d="M34 100C34 74 46 62 60 62 76 62 88 76 88 100Z" fill="#6f7f5a" />
        <path d="M60 62C76 62 88 76 88 100H74C74 84 70 70 60 62Z" fill="#4c5a3e" />
        <path d="M46 100C46 84 52 76 61 76 70 76 76 86 76 100Z" fill="#0c3021" />
        <path d="M54 100 57 88 61 100ZM62 100 66 91 70 100Z" fill="#74e0ab" />
      </>
    )}
    {level === 2 && (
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
    {level === 3 && (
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

const ruby = (level: number, r: R): ReactNode => (
  <>
    <rect width="120" height="120" fill="#f08a4b" />
    <path d="M0 0H120V28C84 40 46 16 0 32Z" fill="#dd5f3d" />
    <circle cx={n(r(38, 80))} cy={n(r(28, 40))} r="14" fill="#ffd98a" />
    <Mesa x={r(8, 22)} y={r(48, 58)} w={20} base={100} lit="#d75a40" shade="#a93432" />
    <Mesa x={r(98, 112)} y={r(42, 54)} w={22} base={100} lit="#d75a40" shade="#a93432" />
    {level === 1 && (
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
    {level === 2 && (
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
    {level === 3 && (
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
    <path d="M0 106C30 96 70 112 120 100V120H0Z" fill="#8f2430" />
    <path d="M0 114C40 106 90 120 120 110V120H0Z" fill="#5e1521" />
  </>
);

const onyx = (level: number, r: R): ReactNode => {
  const stars = Array.from({ length: 9 }, () => [n(r(4, 116)), n(r(4, 44))]);
  return (
    <>
      <rect width="120" height="120" fill="#31394a" />
      <path d="M0 0H120V32C82 44 44 20 0 36Z" fill="#252b39" />
      {level !== 1 && stars.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".9" fill="#fff4cf" />)}
      {level === 1 && (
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
      {level === 2 && (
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
      {level === 3 && (
        <>
          <circle cx={n(r(24, 34))} cy="26" r="9" fill="#ffeab5" />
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
      <path d="M0 100C36 92 80 106 120 96V120H0Z" fill="#1b202b" />
      <path d="M0 112C40 104 84 118 120 108V120H0Z" fill="#10131a" />
    </>
  );
};

const SCENES: Record<Suit, (level: number, r: R) => ReactNode> = { diamond, sapphire, emerald, ruby, onyx };

/** An original poster landscape: the suit sets the place, the level what stands in it. */
export const CardScene = memo(({ card, className }: { card: Card; className?: string }) => {
  const seed = cardSeed(card);
  const flip = seed % 2 === 1 ? -1 : 1;
  // Three framings per scene keep neighbours of one suit from looking identical.
  const zoom = [1, 1.16, 1.34][Math.floor(seed / 2) % 3];
  const shift = 60 + ([0, 9, -9][Math.floor(seed / 6) % 3] * (zoom - 1)) / 0.34;
  return (
    <svg className={className} viewBox="0 0 120 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <g transform={`translate(${n(shift)} 120) scale(${flip * zoom} ${zoom}) translate(-60 -118)`}>{SCENES[card.gem](card.level, seeded(seed))}</g>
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
