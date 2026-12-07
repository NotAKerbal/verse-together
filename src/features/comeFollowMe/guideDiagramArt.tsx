import type { ReactNode } from "react";
import styles from "./guideDiagrams.module.css";

function Scene({ viewBox, children }: { viewBox: string; children: ReactNode }) {
  return (
    <svg className={styles.scene} viewBox={viewBox} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

function place(x: number, y: number, scale = 1, flip = false, rotate = 0) {
  return `translate(${x} ${y}) rotate(${rotate}) scale(${flip ? -scale : scale} ${scale})`;
}

function Horse({ x, y, scale = 1, flip = false, className }: { x: number; y: number; scale?: number; flip?: boolean; className?: string }) {
  return (
    <g transform={place(x, y, scale, flip)} className={className}>
      <path className={styles.paper} d="M6 -14 C6 -21 10 -23 16 -22 L28 -22 C31 -22 32 -20 32 -17 L31 -13 C30 -11 27 -11 25 -11 L11 -11 C8 -11 6 -12 6 -14 Z" />
      <path className={styles.paper} d="M28 -21 L34 -31 C35 -33 37 -33 38 -32 L43 -27 C44 -26 43 -24 41 -25 L37 -27 L32 -18" />
      <path d="M35 -32 L35 -35 M6 -18 C2 -17 1 -13 2 -9 M10 -11 L9 0 M14 -11 L15 0 M25 -11 L24 0 M29 -12 L31 0" />
    </g>
  );
}

function Myrtle({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  const leaves: Array<[number, number, number]> = [
    [-7, -15, -30], [-3, -21, -60], [2, -24, 70], [7, -19, 30], [0, -15, 10], [-9, -9, -20], [8, -11, 40], [4, -28, -40], [-6, -26, 50],
  ];
  return (
    <g transform={place(x, y, scale)}>
      <path d="M0 0 V-16 M0 -8 L-6 -13 M0 -11 L6 -18" />
      {leaves.map(([lx, ly, angle]) => (
        <ellipse key={`${lx}-${ly}`} cx={lx} cy={ly} rx="3.4" ry="1.5" transform={`rotate(${angle} ${lx} ${ly})`} className={styles.wash} />
      ))}
    </g>
  );
}

function House({ x, y, w, h, door = true }: { x: number; y: number; w: number; h: number; door?: boolean }) {
  const roof = w * 0.42;
  return (
    <g>
      <path className={styles.paper} d={`M${x} ${y} V${y - h} L${x + w / 2} ${y - h - roof} L${x + w} ${y - h} V${y} Z`} />
      {door ? <path d={`M${x + w / 2 - 2.5} ${y} V${y - 6} H${x + w / 2 + 2.5} V${y}`} /> : null}
    </g>
  );
}

function Flame({ x, y, scale = 1, rotate = 0 }: { x: number; y: number; scale?: number; rotate?: number }) {
  return <path className={styles.flame} transform={place(x, y, scale, false, rotate)} d="M0 0 C-3 -2 -3 -6 0 -10 C0.5 -7 3 -6 3 -3 C3 -1 1.5 0.5 0 0 Z" />;
}

const ROBE = "M-14 18 L-10 -12 L-18 -6 L-22 -12 L-8 -22 L-3 -22 L0 -17 L3 -22 L8 -22 L22 -12 L18 -6 L10 -12 L14 18 Z";

function Robe({ x, y, rotate = 0, className }: { x: number; y: number; rotate?: number; className?: string }) {
  return <path className={className ?? styles.paper} transform={place(x, y, 1, false, rotate)} d={ROBE} />;
}

function Chariot({ x, y, scale = 1, flip = false, className }: { x: number; y: number; scale?: number; flip?: boolean; className?: string }) {
  return (
    <g transform={place(x, y, scale, flip)} className={className}>
      <path className={styles.paper} d="M0 -17 H12 V-8 H0 Z" />
      <path d="M12 -11 L20 -12" />
      <circle cx="6" cy="-6" r="6" className={styles.paper} />
      <path d="M6 -12 V0 M0 -6 H12" />
      <Horse x={17} y={0} scale={0.55} />
    </g>
  );
}

function Tree({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  const leaves: Array<[number, number, number]> = [
    [-12, -36, -30], [-6, -42, 20], [2, -44, -10], [10, -40, 40], [14, -32, -20], [-14, -28, 30], [-4, -34, 60], [6, -30, -50], [0, -50, 10], [-10, -46, -60], [12, -48, 50],
  ];
  return (
    <g transform={place(x, y, 1, flip)}>
      <path d="M-2 0 C-4 -10 3 -16 -1 -24 M-1 -24 L-8 -32 M-1 -24 L6 -30 M2 -14 L8 -20" />
      {leaves.map(([lx, ly, angle]) => (
        <ellipse key={`${lx}-${ly}`} cx={lx} cy={ly} rx="4" ry="1.6" transform={`rotate(${angle} ${lx} ${ly})`} />
      ))}
      {[[-7, -39], [5, -36], [9, -45], [-2, -46], [-9, -31]].map(([ox, oy]) => (
        <circle key={`${ox}-${oy}`} cx={ox} cy={oy} r="1.6" className={styles.solid} />
      ))}
    </g>
  );
}

export function HorsesAmongMyrtles() {
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M4 92 C40 92 52 108 80 108 C108 108 120 92 156 92" />
      <Myrtle x={18} y={95} scale={1.7} />
      <Myrtle x={146} y={93} scale={1.6} />
      <Myrtle x={130} y={102} scale={1.1} />
      <Horse x={98} y={96} scale={0.95} className={styles.soft} />
      <Horse x={112} y={84} scale={0.8} className={styles.soft} />
      <Horse x={36} y={107} scale={1.5} className={styles.accent} />
    </Scene>
  );
}

const HORN = "M-4 0 C-5 -14 -1 -28 8 -38 C4 -26 3 -13 4 0 Z";

export function HornsAndCarpenters() {
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M8 100 H76" />
      {[[18, -10], [33, -4], [48, 3], [63, 9]].map(([hx, angle]) => (
        <g key={hx} transform={place(hx, 100, 1.15, false, angle)}>
          <path className={styles.wash} d={HORN} />
          <path className={styles.accent} d="M-4 -18 l3 2 l2 -3 l3 2" />
        </g>
      ))}
      <g transform={place(98, 34, 1, false, -40)}>
        <path d="M0 0 V34" />
        <path className={styles.wash} d="M-8 -5 H8 V2 H-8 Z" />
      </g>
      <g transform={place(122, 44, 1, false, -30)}>
        <path className={styles.wash} d="M-3 0 H3 V14 H-3 Z" />
        <path d="M-2 14 V30 L0 34 L2 30 V14" />
      </g>
      <g transform={place(140, 62, 1, false, -20)}>
        <path d="M0 6 V34" />
        <rect className={styles.wash} x="-8" y="-6" width="16" height="12" rx="4" />
      </g>
      <g transform={place(106, 104, 1, false, -12)}>
        <path className={styles.paper} d="M0 -4 L36 -6 L36 2 L0 4 Z" />
        <path d="M3 4 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 2" />
        <path d="M36 -8 C44 -8 46 4 36 4" />
      </g>
      <path className={styles.accent} d="M84 40 l-8 5 M86 50 l-9 2 M76 62 l-6 -1" />
    </Scene>
  );
}

export function MeasuringLine() {
  const flames = Array.from({ length: 14 }, (_, index) => (index * 360) / 14);
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M4 104 H60" />
      <path d="M30 104 V76 M24 104 L30 96 L36 104" />
      <circle cx="30" cy="70" r="8" className={styles.wash} />
      <circle cx="30" cy="70" r="4" />
      <path d="M38 70 L74 72" />
      <path d="M46 68 v4 M52 68.4 v4 M58 68.7 v4 M64 69.1 v4 M70 69.4 v4" />
      <circle cx="112" cy="70" r="33" className={styles.accentDash} />
      {flames.map((angle) => {
        const rad = (angle * Math.PI) / 180;
        return <Flame key={angle} x={112 + Math.cos(rad) * 33} y={70 + Math.sin(rad) * 33} scale={1.1} rotate={angle + 90} />;
      })}
      <House x={92} y={88} w={14} h={12} />
      <House x={106} y={86} w={16} h={18} />
      <House x={122} y={90} w={12} h={10} />
      <House x={98} y={70} w={10} h={8} door={false} />
      <House x={114} y={62} w={10} h={8} door={false} />
    </Scene>
  );
}

export function CleanGarments() {
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M6 106 H154" />
      <g className={styles.soft}>
        <Robe x={36} y={86} rotate={-72} />
        {[[30, 82], [40, 90], [24, 92], [46, 78], [34, 96]].map(([dx, dy]) => (
          <circle key={`${dx}-${dy}`} cx={dx} cy={dy} r="1.8" className={styles.solid} />
        ))}
      </g>
      <path className={styles.accent} d="M58 70 C72 58 88 58 98 66" />
      <path className={styles.accentFill} d="M100 68 L92 67 L97 61 Z" />
      <Robe x={124} y={78} />
      <path className={styles.accent} d="M111 94 H137" />
      <path className={styles.paper} d="M114 42 C113 33 118 28 124 28 C130 28 135 33 134 42 Z" />
      <path className={styles.accent} d="M114 38 H134" />
      <path d="M140 104 C143 98 146 95 152 92 M144 99 l-4 -3 M147 96 l1 -5" />
    </Scene>
  );
}

export function CandlestickAndOlives() {
  const lamps = [62, 68, 74, 80, 86, 92, 98];
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M6 106 H154" />
      <Tree x={28} y={106} />
      <Tree x={132} y={106} flip />
      <path d="M68 106 H92 M72 106 L80 98 L88 106 M80 98 V56" />
      <path className={styles.wash} d="M58 46 C60 58 100 58 102 46 Z" />
      {lamps.map((lx) => (
        <g key={lx}>
          <path className={styles.paper} d={`M${lx - 2.6} 46 Q${lx} 50 ${lx + 2.6} 46`} />
          <Flame x={lx} y={45} scale={0.9} />
        </g>
      ))}
      <path className={styles.accentDash} d="M40 66 C48 66 52 58 60 54" />
      <path className={styles.accentDash} d="M120 66 C112 66 108 58 100 54" />
    </Scene>
  );
}

export function FlyingScroll() {
  return (
    <Scene viewBox="0 16 160 96">
      <path className={styles.soft} d="M8 34 H38 M14 44 H42 M6 54 H34" />
      <g transform="rotate(-6 90 42)">
        <rect className={styles.paper} x="52" y="22" width="76" height="38" />
        <path className={styles.soft} d="M60 31 H120 M60 37 H114 M60 43 H120 M60 49 H110 M60 55 H118" />
        <ellipse className={styles.wash} cx="52" cy="41" rx="4" ry="21" />
        <ellipse className={styles.wash} cx="128" cy="41" rx="4" ry="21" />
      </g>
      <path className={styles.accentDash} d="M100 66 C104 74 110 78 116 82" />
      <path d="M6 106 H154" />
      <House x={104} y={106} w={34} h={20} />
    </Scene>
  );
}

const WING = "M0 0 C-12 -6 -26 -4 -36 4 C-26 2 -18 4 -13 8 C-19 9 -24 13 -27 19 C-18 14 -8 12 0 8 Z";

export function EphahBasket() {
  return (
    <Scene viewBox="0 16 160 96">
      <path d="M6 106 H154" />
      <path d="M118 106 C124 96 146 96 152 106" />
      <House x={128} y={100} w={14} h={9} />
      <path className={styles.paper} transform={place(54, 36)} d={WING} />
      <path className={styles.paper} transform={place(86, 36, 1, true)} d={WING} />
      <path className={styles.soft} transform={place(54, 36)} d="M-14 1 L-22 6 M-8 2 L-14 10" />
      <path className={styles.soft} transform={place(86, 36, 1, true)} d="M-14 1 L-22 6 M-8 2 L-14 10" />
      <path d="M54 40 L54 58 M86 40 L86 58" />
      <path className={styles.paper} d="M50 62 L54 92 C58 96 82 96 86 92 L90 62 Z" />
      <path d="M51 70 C62 73 78 73 89 70 M52 78 C62 81 78 81 88 78 M53 86 C62 89 78 89 87 86 M62 63 L64 94 M70 63 V95 M78 63 L76 94" />
      <ellipse className={styles.solid} cx="70" cy="60" rx="21" ry="4.5" />
      <path className={styles.accentDash} d="M94 74 C108 72 120 80 126 90" />
      <path className={styles.accentFill} d="M128 94 L121 90 L127 86 Z" />
    </Scene>
  );
}

export function FourChariots() {
  return (
    <Scene viewBox="0 16 160 96">
      <path className={styles.wash} d="M0 104 L18 40 L36 104 Z" />
      <path className={styles.wash} d="M124 104 L142 40 L160 104 Z" />
      <path className={styles.soft} d="M12 62 L24 62 M10 76 L28 76 M136 62 L148 62 M134 76 L152 76" />
      <path d="M0 104 H160" />
      <Chariot x={77} y={78} scale={0.9} flip className={styles.soft} />
      <Chariot x={83} y={78} scale={0.9} className={styles.soft} />
      <Chariot x={76} y={104} scale={1.3} flip className={styles.accent} />
      <Chariot x={84} y={104} scale={1.3} />
    </Scene>
  );
}

export function JusticeScale() {
  return (
    <Scene viewBox="0 0 80 64">
      <path d="M40 58 V16 M28 58 H52" />
      <path className={styles.accent} d="M14 18 H66" />
      <circle cx="40" cy="15" r="2.5" className={styles.paper} />
      <path d="M18 18 L11 38 M18 18 L25 38 M62 18 L55 38 M62 18 L69 38" />
      <path className={styles.wash} d="M9 38 Q18 47 27 38 Z" />
      <path className={styles.wash} d="M53 38 Q62 47 71 38 Z" />
    </Scene>
  );
}

export function MercyBread() {
  return (
    <Scene viewBox="0 0 80 64">
      <path d="M4 62 L20 50 M12 64 L27 54" />
      <path className={styles.paper} d="M20 50 C24 46 30 46 34 48 L66 46 C70 46 71 49 68 51 L56 55 C48 60 36 62 26 56 Z" />
      <path d="M50 49 C56 49 62 48.6 67 48.3 M50 51.6 C55 51.6 59 51.6 62 52" />
      <path className={styles.paper} d="M24 50 C22 44 24 40 28 40 C31 40 32 43 31 47" />
      <path className={styles.accentWash} d="M33 47 C32 37 39 31 47 31 C56 31 62 37 61 46 Z" />
      <path className={styles.accent} d="M39 39 L44 35 M45 41 L51 36 M52 43 L57 39" />
    </Scene>
  );
}

export function HumbleWalk() {
  const steps = Array.from({ length: 6 }, (_, index) => index / 5);
  const angle = (Math.atan2(-46, 52) * 180) / Math.PI + 90;
  const prints = (offset: number) =>
    steps.map((t, index) => {
      const side = index % 2 ? 3.2 : -3.2;
      const cx = 12 + 52 * t + 0.65 * (side + offset);
      const cy = 58 - 46 * t + 0.76 * (side + offset);
      const scale = 1 - t * 0.3;
      return <ellipse key={`${offset}-${index}`} cx={cx} cy={cy} rx={2.8 * scale} ry={4.6 * scale} transform={`rotate(${angle} ${cx} ${cy})`} />;
    });
  return (
    <Scene viewBox="0 0 80 64">
      <path className={styles.soft} d="M4 60 C20 50 30 40 46 28 C56 20 64 12 74 6" />
      <g className={styles.wash}>{prints(-7)}</g>
      <g className={styles.accentWash}>{prints(8)}</g>
    </Scene>
  );
}
