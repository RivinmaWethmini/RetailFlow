import type { ArtKind } from "@/domain/types";

/** Original vector product illustrations (no third-party photography or licences involved). */
export function ProductArt({ kind, color, className }: { kind: ArtKind; color: string; className?: string }) {
  const shade = "rgb(0 0 0 / 0.14)";
  const light = "rgb(255 255 255 / 0.22)";
  const shapes: Record<ArtKind, React.ReactNode> = {
    tee: (<><path d="M30 28 L50 18 Q60 30 70 18 L90 28 L106 52 L90 60 L84 52 V100 H36 V52 L30 60 L14 52 Z" fill={color} /><path d="M50 18 Q60 30 70 18 Q60 38 50 18Z" fill={shade} /><path d="M36 52 V100 H44 V54Z" fill={light} /></>),
    shirt: (<><path d="M28 26 L48 16 L60 28 L72 16 L92 26 L108 56 L92 64 L86 54 V104 H34 V54 L28 64 L12 56 Z" fill={color} /><path d="M48 16 L60 28 L60 104 H58 L48 40Z" fill={light} /><path d="M48 16 L60 28 L72 16 L66 14 L60 20 L54 14Z" fill={shade} /><circle cx="60" cy="48" r="1.6" fill={shade} /><circle cx="60" cy="64" r="1.6" fill={shade} /><circle cx="60" cy="80" r="1.6" fill={shade} /></>),
    hoodie: (<><path d="M30 30 Q60 6 90 30 L108 60 L94 68 L88 58 V102 H32 V58 L26 68 L12 60 Z" fill={color} /><path d="M44 26 Q60 44 76 26 Q60 12 44 26Z" fill={shade} /><rect x="44" y="76" width="32" height="14" rx="3" fill={light} /><path d="M56 40 V56 M64 40 V56" stroke={shade} strokeWidth="1.5" /></>),
    dress: (<><path d="M46 14 H54 L60 26 L66 14 H74 L76 44 L96 106 H24 L44 44 Z" fill={color} /><path d="M44 44 H76 L78 54 H42Z" fill={shade} /><path d="M60 54 L66 106 H72 L62 54Z" fill={light} /></>),
    trousers: (<><path d="M34 12 H86 L92 106 H66 L60 44 L54 106 H28 Z" fill={color} /><rect x="34" y="12" width="52" height="8" fill={shade} /><path d="M60 20 V44" stroke={shade} strokeWidth="1.5" /><path d="M36 20 L30 106 H38 L42 20Z" fill={light} /></>),
    bag: (<><path d="M44 40 Q44 14 60 14 Q76 14 76 40" fill="none" stroke={shade} strokeWidth="5" strokeLinecap="round" /><path d="M24 40 H96 L102 106 H18 Z" fill={color} /><path d="M24 40 H96 L97 52 H23Z" fill={shade} /><path d="M26 56 L22 104 H32Z" fill={light} /></>),
    cap: (<><path d="M24 74 Q24 28 62 28 Q98 28 98 74 Z" fill={color} /><path d="M92 70 Q114 72 112 84 Q100 80 86 80Z" fill={shade} /><path d="M62 28 V74" stroke={shade} strokeWidth="1.5" /><path d="M32 66 Q36 40 56 32 Q42 46 40 70Z" fill={light} /></>),
    shoe: (<><path d="M14 84 L18 56 Q22 46 34 52 Q42 62 58 62 Q80 62 98 76 Q108 80 108 90 V96 H14Z" fill={color} /><path d="M14 90 H108 V98 H14Z" fill={shade} /><path d="M38 56 L44 64 M48 58 L54 66" stroke={shade} strokeWidth="2" strokeLinecap="round" /><path d="M20 62 L22 80 H30 L28 58Z" fill={light} /></>),
  };
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={`${kind} illustration`} className={className}>
      {shapes[kind]}
    </svg>
  );
}
