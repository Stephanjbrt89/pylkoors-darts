// lib/engines/castleCrushers.ts
// Pure 5-level Castle Crushers blueprints, dartboard mapping, scoring & turn engine

export const CASTLE_DARTS_PER_TURN = 3;
export const CASTLE_MAX_DARTS_PER_LEVEL = 9;
export const CASTLE_TOTAL_LEVELS = 5;
export const CASTLE_CLEAR_THRESHOLD = 0.9; // 90% displaced/destroyed = castle crushed & level finished
export const CASTLE_CLEAR_BONUS = 150;

export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

// Dartboard projection in 3D world space (centered snugly over the castle silhouette at z = 0)
export const CASTLE_BOARD_CENTER_X = 0;
export const CASTLE_BOARD_CENTER_Y = 3.9;
export const CASTLE_BOARD_RADIUS = 4.65;

export type CastlePieceKind =
  | 'STONE_BLOCK'
  | 'TOWER_DRUM'
  | 'CRENEL'
  | 'ARCH_PILLAR'
  | 'ARCH_LINTEL'
  | 'TIMBER_BEAM'
  | 'BARREL';

export interface CastleTerrace {
  id: string;
  x: number;
  y: number; // Top surface height? No, center Y
  z: number;
  w: number;
  h: number;
  d: number;
  tint: string;
}

export interface CastlePieceSpec {
  id: string;
  kind: CastlePieceKind;
  x: number;
  y: number; // Center Y
  z: number;
  w: number; // Width (or diameter for cylinder-like shapes)
  h: number;
  d: number; // Depth
  mass: number;
  points: number;
  rotY?: number;
  tintIndex?: number;
  /** Optional suspended beam ID if tied to crane arm ropes */
  ropeAnchor?: {
    x: number;
    y: number;
    z: number;
    leftOffsetX: number;
    rightOffsetX: number;
  };
}

export interface CraneArmSpec {
  baseX: number;
  baseY: number;
  baseZ: number;
  tipX: number;
  tipY: number;
  tipZ: number;
}

export interface CastleBlueprint {
  level: number;
  name: string;
  subtitle: string;
  terraces: CastleTerrace[];
  pieces: CastlePieceSpec[];
  craneArm?: CraneArmSpec;
  barrelCount: number;
}

export const BARREL_HEIGHT = 1.08;
export const BARREL_DIAMETER = 0.78;
export const BARREL_POINTS = 45;

// Helper builders guarantee exact resting heights (no overlaps, no floating blocks)
function pushTower(
  out: CastlePieceSpec[],
  prefix: string,
  cx: number,
  baseY: number,
  cz: number,
  tiers: number,
  diameter = 1.38,
  tierH = 0.92
) {
  let y = baseY;
  for (let i = 0; i < tiers; i++) {
    out.push({
      id: `${prefix}_t${i}`,
      kind: 'TOWER_DRUM',
      x: cx,
      y: y + tierH / 2,
      z: cz,
      w: diameter,
      h: tierH,
      d: diameter,
      mass: 2.3,
      points: 18,
      tintIndex: i % 3,
    });
    y += tierH;
  }
  // Crenellation crown ring (3 crisp merlons around front/sides for clean silhouette)
  const capH = 0.34;
  const r = diameter * 0.38;
  const offsets = [
    [-r, 0],
    [r, 0],
    [0, r * 0.75],
  ];
  offsets.forEach(([ox, oz], idx) => {
    out.push({
      id: `${prefix}_c${idx}`,
      kind: 'CRENEL',
      x: cx + ox,
      y: y + capH / 2,
      z: cz + oz * 0.4,
      w: 0.34,
      h: capH,
      d: 0.34,
      mass: 0.65,
      points: 8,
      tintIndex: idx % 3,
    });
  });
  return y + capH;
}

function pushArchSpan(
  out: CastlePieceSpec[],
  prefix: string,
  cx: number,
  baseY: number,
  cz: number,
  spanWidth = 2.0,
  pillarH = 1.35,
  depth = 0.88
) {
  const pillarW = 0.48;
  const lintelH = 0.42;
  const halfSpan = spanWidth / 2 - pillarW / 2;

  out.push({
    id: `${prefix}_pl`,
    kind: 'ARCH_PILLAR',
    x: cx - halfSpan,
    y: baseY + pillarH / 2,
    z: cz,
    w: pillarW,
    h: pillarH,
    d: depth,
    mass: 1.5,
    points: 14,
    tintIndex: 0,
  });
  out.push({
    id: `${prefix}_pr`,
    kind: 'ARCH_PILLAR',
    x: cx + halfSpan,
    y: baseY + pillarH / 2,
    z: cz,
    w: pillarW,
    h: pillarH,
    d: depth,
    mass: 1.5,
    points: 14,
    tintIndex: 1,
  });
  out.push({
    id: `${prefix}_lt`,
    kind: 'ARCH_LINTEL',
    x: cx,
    y: baseY + pillarH + lintelH / 2,
    z: cz,
    w: spanWidth + 0.16,
    h: lintelH,
    d: depth,
    mass: 1.65,
    points: 16,
    tintIndex: 2,
  });
  return baseY + pillarH + lintelH;
}

function pushWallRow(
  out: CastlePieceSpec[],
  prefix: string,
  cx: number,
  baseY: number,
  cz: number,
  count: number,
  bw = 0.78,
  bh = 0.54,
  bd = 0.76,
  gap = 0.04
) {
  const totalW = count * bw + (count - 1) * gap;
  const startX = cx - totalW / 2 + bw / 2;
  for (let i = 0; i < count; i++) {
    out.push({
      id: `${prefix}_b${i}`,
      kind: 'STONE_BLOCK',
      x: startX + i * (bw + gap),
      y: baseY + bh / 2,
      z: cz,
      w: bw,
      h: bh,
      d: bd,
      mass: 1.05,
      points: 10,
      tintIndex: i % 3,
    });
  }
  return baseY + bh;
}

function pushBarrel(
  out: CastlePieceSpec[],
  id: string,
  x: number,
  surfaceY: number,
  z: number
) {
  out.push({
    id,
    kind: 'BARREL',
    x,
    y: surfaceY + BARREL_HEIGHT / 2,
    z,
    w: BARREL_DIAMETER,
    h: BARREL_HEIGHT,
    d: BARREL_DIAMETER,
    mass: 0.9,
    points: BARREL_POINTS,
  });
}

function makeTerrace(
  id: string,
  x: number,
  topY: number,
  z: number,
  w: number,
  h: number,
  d: number,
  tint: string
): CastleTerrace {
  return { id, x, y: topY - h / 2, z, w, h, d, tint };
}

// ---------- 5 HANDCRAFTED MEDIEVAL CASTLE BLUEPRINTS ----------

function buildLevel1(): CastleBlueprint {
  // Outpost Gate — wide approachable twin towers, arched central gatehouse, 2 juicy barrels
  const terraces: CastleTerrace[] = [
    makeTerrace('cliff_base', 0, 1.0, 0.0, 10.6, 5.2, 4.4, '#8d6c5a'),
    makeTerrace('cliff_left', -3.35, 2.2, -0.35, 2.35, 1.2, 2.1, '#7f5f4e'),
    makeTerrace('cliff_right', 3.35, 2.2, -0.35, 2.35, 1.2, 2.1, '#7f5f4e'),
  ];

  const pieces: CastlePieceSpec[] = [];
  // Central arched gatehouse
  const archTop = pushArchSpan(pieces, 'gate', 0, 1.0, 0.25, 2.6, 1.65, 0.92);
  pushWallRow(pieces, 'gate_top', 0, archTop, 0.25, 3, 0.78, 0.56, 0.8);
  // Central barrel right inside the gate opening + upper roof barrel
  pushBarrel(pieces, 'barrel_gate', 0, 1.0, 0.25);
  pushBarrel(pieces, 'barrel_roof', 0, archTop + 0.56, 0.25);

  // Flanking watchtowers on raised terracotta shoulders
  pushTower(pieces, 'tw_l', -3.35, 2.2, -0.35, 3, 1.38, 0.9);
  pushTower(pieces, 'tw_r', 3.35, 2.2, -0.35, 3, 1.38, 0.9);

  // Low curtain connector blocks sitting cleanly in front of shoulder cliffs
  pushWallRow(pieces, 'curt_l', -1.85, 1.0, 1.25, 1, 0.9, 0.65, 0.78);
  pushWallRow(pieces, 'curt_r', 1.85, 1.0, 1.25, 1, 0.9, 0.65, 0.78);

  return {
    level: 1,
    name: 'Outpost Gate',
    subtitle: 'Hit the central powder keg to blow the gatehouse wide open',
    terraces,
    pieces,
    barrelCount: pieces.filter((p) => p.kind === 'BARREL').length,
  };
}

function buildLevel2(): CastleBlueprint {
  // Twin Ramparts — multi-level courtyard with arched inner bridge and 3 staggered barrels
  const terraces: CastleTerrace[] = [
    makeTerrace('cliff_low', 0, 0.8, 0.65, 10.8, 5.2, 3.6, '#876554'),
    makeTerrace('cliff_mid', 0, 2.8, -1.25, 9.2, 2.0, 2.2, '#7a5948'),
    makeTerrace('cliff_front', 0, 1.4, 2.1, 4.2, 0.6, 1.45, '#967462'),
  ];

  const pieces: CastlePieceSpec[] = [];
  // Front bastion tower + barrel
  pushTower(pieces, 'front_tw', -0.9, 1.4, 2.05, 2, 1.24, 0.82);
  pushBarrel(pieces, 'barrel_front', 0.95, 1.4, 2.05);

  // Middle rampart arches cleanly in front of cliff_mid
  const midL = pushArchSpan(pieces, 'arch_l', -2.55, 0.8, 0.45, 2.1, 1.3, 0.82);
  const midR = pushArchSpan(pieces, 'arch_r', 2.55, 0.8, 0.45, 2.1, 1.3, 0.82);
  pushBarrel(pieces, 'barrel_left', -2.55, midL, 0.45);

  // Upper citadel tier
  pushTower(pieces, 'up_l', -2.95, 2.8, -1.25, 3, 1.32, 0.9);
  pushTower(pieces, 'up_r', 2.95, 2.8, -1.25, 3, 1.32, 0.9);
  const upArch = pushArchSpan(pieces, 'up_mid', 0, 2.8, -1.25, 2.5, 1.55, 0.88);
  pushTower(pieces, 'up_keep', 0, upArch, -1.25, 2, 1.3, 0.88);
  pushBarrel(pieces, 'barrel_center', 0, 2.8, -1.25);

  // Side accent buttress wall
  pushWallRow(pieces, 'side_r', 2.55, midR, 0.45, 2, 0.72, 0.56, 0.74);

  return {
    level: 2,
    name: 'Twin Ramparts',
    subtitle: 'Crack the upper arch to drop the keep onto the center barrel',
    terraces,
    pieces,
    barrelCount: pieces.filter((p) => p.kind === 'BARREL').length,
  };
}

function buildLevel3(): CastleBlueprint {
  // Cliffside Keep — steep vertical stack with recessed powder kegs and twin hanging arches
  const terraces: CastleTerrace[] = [
    makeTerrace('cliff_base', 0, 0.6, 1.15, 11.0, 5.2, 2.8, '#836150'),
    makeTerrace('cliff_tier1', 0, 2.4, -0.7, 9.6, 1.8, 2.0, '#785746'),
    makeTerrace('cliff_tier2', 0, 4.2, -2.35, 5.8, 1.8, 2.0, '#6f4f3f'),
  ];

  const pieces: CastlePieceSpec[] = [];
  // Tier 0 outer towers + center barrel
  pushTower(pieces, 't0_l', -3.65, 0.6, 1.15, 2, 1.28, 0.88);
  pushTower(pieces, 't0_r', 3.65, 0.6, 1.15, 2, 1.28, 0.88);
  const lowSpan = pushArchSpan(pieces, 't0_a', 0, 0.6, 1.2, 2.7, 1.4, 0.88);
  pushBarrel(pieces, 'barrel_t0', 0, 0.6, 1.2);
  pushWallRow(pieces, 't0_parapet', 0, lowSpan, 1.2, 3, 0.74, 0.48, 0.76);

  // Tier 1 flanking arches + left/right barrels (clear of tier2 cliff & towers)
  const t1l = pushArchSpan(pieces, 't1_l', -3.15, 2.4, -0.55, 2.05, 1.35, 0.82);
  const t1r = pushArchSpan(pieces, 't1_r', 3.15, 2.4, -0.55, 2.05, 1.35, 0.82);
  pushBarrel(pieces, 'barrel_t1_l', -3.15, t1l, -0.55);
  pushBarrel(pieces, 'barrel_t1_r', 3.15, t1r, -0.55);

  // Tier 2 towering keep
  pushTower(pieces, 't2_l', -1.85, 4.2, -2.25, 3, 1.25, 0.86);
  pushTower(pieces, 't2_r', 1.85, 4.2, -2.25, 3, 1.25, 0.86);
  const keepArch = pushArchSpan(pieces, 't2_mid', 0, 4.2, -2.25, 2.0, 1.4, 0.85);
  pushWallRow(pieces, 't2_cap', 0, keepArch, -2.25, 2, 0.82, 0.56, 0.78);
  pushBarrel(pieces, 'barrel_t2', 0, 4.2, -2.25);

  return {
    level: 3,
    name: 'Cliffside Keep',
    subtitle: 'Trigger a chain reaction down the vertical terraces',
    terraces,
    pieces,
    barrelCount: pieces.filter((p) => p.kind === 'BARREL').length,
  };
}

function buildLevel4(): CastleBlueprint {
  // Hanging Siege — directly inspired by the Dartsee Level 4 screenshot!
  // Dramatic overarching crane arm with suspended timber beams & 3 barrels above multi-arch walls
  const terraces: CastleTerrace[] = [
    makeTerrace('cliff_bot', 0, 0.5, 1.55, 6.2, 5.2, 2.0, '#947260'),
    makeTerrace('cliff_mid', 0, 2.5, 0.0, 9.6, 2.0, 2.0, '#846352'),
    makeTerrace('cliff_top', 0, 4.5, -1.65, 10.6, 2.0, 1.9, '#735343'),
  ];

  const pieces: CastlePieceSpec[] = [];
  // Lower curved-style front bastion
  pushArchSpan(pieces, 'bot_al', -1.7, 0.5, 1.5, 1.7, 1.15, 0.72);
  pushArchSpan(pieces, 'bot_ar', 1.7, 0.5, 1.5, 1.7, 1.15, 0.72);
  pushTower(pieces, 'bot_tw', 0, 0.5, 1.6, 2, 1.22, 0.82);

  // Mid terrace: 4 sturdy towers matching screenshot silhouette
  pushTower(pieces, 'mid_l2', -3.65, 2.5, 0.05, 2, 1.22, 0.88);
  pushTower(pieces, 'mid_l1', -1.25, 2.5, 0.05, 2, 1.22, 0.88);
  pushTower(pieces, 'mid_r1', 1.25, 2.5, 0.05, 2, 1.22, 0.88);
  pushTower(pieces, 'mid_r2', 3.65, 2.5, 0.05, 2, 1.22, 0.88);
  pushWallRow(pieces, 'mid_wl', -2.45, 2.5, 0.05, 1, 1.0, 0.7, 0.65);
  pushWallRow(pieces, 'mid_wr', 2.45, 2.5, 0.05, 1, 1.0, 0.7, 0.65);

  // Top terrace: arched wall + tall central keep (flat crown barrel sits directly on drum top)
  pushArchSpan(pieces, 'top_al', -3.45, 4.5, -1.55, 1.9, 1.25, 0.72);
  pushArchSpan(pieces, 'top_ar', 3.45, 4.5, -1.55, 1.9, 1.25, 0.72);
  const keepY = 4.5;
  for (let i = 0; i < 2; i++) {
    pieces.push({
      id: `top_keep_t${i}`,
      kind: 'TOWER_DRUM',
      x: 0,
      y: keepY + i * 0.88 + 0.44,
      z: -1.55,
      w: 1.32,
      h: 0.88,
      d: 1.32,
      mass: 2.3,
      points: 18,
      tintIndex: i % 3,
    });
  }
  const keepTop = keepY + 1.76;

  // Two suspended timber beams from the overhead crane arm, hovering cleanly above the top arches!
  const beamY = 6.75;
  pieces.push({
    id: 'crane_beam_l',
    kind: 'TIMBER_BEAM',
    x: -2.2,
    y: beamY,
    z: -0.35,
    w: 2.35,
    h: 0.34,
    d: 0.72,
    mass: 1.4,
    points: 22,
    ropeAnchor: { x: -2.2, y: 9.35, z: -0.35, leftOffsetX: 0.6, rightOffsetX: 0.6 },
  });
  pieces.push({
    id: 'crane_beam_r',
    kind: 'TIMBER_BEAM',
    x: 2.2,
    y: beamY,
    z: -0.35,
    w: 2.35,
    h: 0.34,
    d: 0.72,
    mass: 1.4,
    points: 22,
    ropeAnchor: { x: 2.2, y: 9.35, z: -0.35, leftOffsetX: -0.6, rightOffsetX: -0.6 },
  });

  // 3 signature red explosive barrels: 2 perched squarely on hanging beams + 1 on the flat central keep
  pushBarrel(pieces, 'barrel_hang_l', -2.2, beamY + 0.17, -0.35);
  pushBarrel(pieces, 'barrel_hang_r', 2.2, beamY + 0.17, -0.35);
  pushBarrel(pieces, 'barrel_keep', 0, keepTop, -1.55);

  return {
    level: 4,
    name: 'Hanging Siege',
    subtitle: 'Shoot the hanging barrels at 12 and 1 o’clock to rain fire on the keep',
    terraces,
    pieces,
    craneArm: {
      baseX: 6.4,
      baseY: 1.2,
      baseZ: -0.35,
      tipX: -2.6,
      tipY: 9.55,
      tipZ: -0.35,
    },
    barrelCount: pieces.filter((p) => p.kind === 'BARREL').length,
  };
}

function buildLevel5(): CastleBlueprint {
  // Grand Citadel — epic final 3-tier fortress with twin bastions, sky bridges, and 5 chained barrels
  const terraces: CastleTerrace[] = [
    makeTerrace('cit_low', 0, 0.5, 1.35, 11.4, 5.2, 2.7, '#815f4e'),
    makeTerrace('cit_mid', 0, 2.5, -0.85, 10.6, 2.0, 2.1, '#725142'),
    makeTerrace('cit_high', 0, 4.5, -2.55, 7.0, 2.0, 2.0, '#664739'),
  ];

  const pieces: CastlePieceSpec[] = [];
  // Lower outer bastions + forward barrels
  pushTower(pieces, 'b_l', -4.15, 0.5, 1.35, 3, 1.32, 0.9);
  pushTower(pieces, 'b_r', 4.15, 0.5, 1.35, 3, 1.32, 0.9);
  const lowGate = pushArchSpan(pieces, 'low_gate', 0, 0.5, 1.4, 2.8, 1.5, 0.9);
  pushBarrel(pieces, 'barrel_low_c', 0, 0.5, 1.4);
  pushWallRow(pieces, 'low_wall_l', -2.35, 0.5, 1.35, 1, 1.0, 0.82, 0.8);
  pushWallRow(pieces, 'low_wall_r', 2.35, 0.5, 1.35, 1, 1.0, 0.82, 0.8);
  pushBarrel(pieces, 'barrel_low_l', -2.35, 1.32, 1.35);
  pushBarrel(pieces, 'barrel_low_r', 2.35, 1.32, 1.35);
  pushWallRow(pieces, 'gate_bridge', 0, lowGate, 1.4, 3, 0.78, 0.44, 0.78);

  // Mid terrace sky arches spread wider so they frame the citadel cleanly without touching high towers
  const mArchL = pushArchSpan(pieces, 'm_al', -3.75, 2.5, -0.75, 2.15, 1.45, 0.84);
  const mArchR = pushArchSpan(pieces, 'm_ar', 3.75, 2.5, -0.75, 2.15, 1.45, 0.84);
  pushWallRow(pieces, 'm_cap_l', -3.75, mArchL, -0.75, 2, 0.82, 0.52, 0.74);
  pushWallRow(pieces, 'm_cap_r', 3.75, mArchR, -0.75, 2, 0.82, 0.52, 0.74);

  // High central citadel keep + upper twin barrels seated squarely on flat tower drums
  for (let i = 0; i < 3; i++) {
    pieces.push({
      id: `h_tl_t${i}`,
      kind: 'TOWER_DRUM',
      x: -2.25,
      y: 4.5 + i * 0.9 + 0.45,
      z: -2.45,
      w: 1.28,
      h: 0.9,
      d: 1.28,
      mass: 2.3,
      points: 18,
      tintIndex: i % 3,
    });
    pieces.push({
      id: `h_tr_t${i}`,
      kind: 'TOWER_DRUM',
      x: 2.25,
      y: 4.5 + i * 0.9 + 0.45,
      z: -2.45,
      w: 1.28,
      h: 0.9,
      d: 1.28,
      mass: 2.3,
      points: 18,
      tintIndex: i % 3,
    });
  }
  const hArch = pushArchSpan(pieces, 'h_mid', 0, 4.5, -2.45, 2.45, 1.5, 0.88);
  pushTower(pieces, 'h_crown', 0, hArch, -2.45, 2, 1.32, 0.85);
  pushBarrel(pieces, 'barrel_h_l', -2.25, 4.5 + 2.7, -2.45);
  pushBarrel(pieces, 'barrel_h_r', 2.25, 4.5 + 2.7, -2.45);

  return {
    level: 5,
    name: 'Grand Citadel',
    subtitle: 'Five powder kegs guard the final fortress—aim high to topple it all',
    terraces,
    pieces,
    barrelCount: pieces.filter((p) => p.kind === 'BARREL').length,
  };
}

export const CASTLE_BLUEPRINTS: readonly CastleBlueprint[] = [
  buildLevel1(),
  buildLevel2(),
  buildLevel3(),
  buildLevel4(),
  buildLevel5(),
];

export function getCastleBlueprint(level: number): CastleBlueprint {
  const idx = Math.max(0, Math.min(CASTLE_BLUEPRINTS.length - 1, level - 1));
  return CASTLE_BLUEPRINTS[idx];
}

// ---------- DARTBOARD -> 3D TARGET MAPPING ----------

export interface CastleBoardTarget {
  raw: string;
  /** World X/Y on the translucent dartboard plane overlaid on the castle */
  x: number;
  y: number;
  /** Normalized board coordinates (-1..1, +y up) */
  nx: number;
  ny: number;
  isMiss: boolean;
}

export function mapDartToCastleTarget(
  segment: string,
  coords?: { x: number; y: number } | null
): CastleBoardTarget {
  const clean = (segment || '').trim().toUpperCase();
  if (!clean || clean === 'MISS' || clean === 'M' || clean === '0') {
    return { raw: 'MISS', x: 0, y: 0, nx: 0, ny: 0, isMiss: true };
  }

  let baseNx = 0;
  let baseNy = 0;
  let targetAngleRad = Math.PI / 2;
  let isBull = false;
  let prefix: 'S' | 'D' | 'T' = 'S';

  if (clean === 'BULL' || clean === 'DBULL' || clean === 'D25' || clean === '50') {
    baseNx = 0;
    baseNy = 0;
    isBull = true;
    prefix = 'D';
  } else if (clean === '25' || clean === 'OBULL' || clean === 'S25' || clean === 'SBULL') {
    baseNx = 0;
    baseNy = 0.06;
    isBull = true;
    prefix = 'S';
  } else {
    const m = clean.match(/^([SDT])?(\d{1,2})$/);
    if (!m) {
      return { raw: clean, x: 0, y: 0, nx: 0, ny: 0, isMiss: true };
    }
    prefix = (m[1] as 'S' | 'D' | 'T') || 'S';
    const num = Number(m[2]);
    const sectorIdx = BOARD_ORDER.indexOf(num as (typeof BOARD_ORDER)[number]);
    if (sectorIdx === -1) {
      return { raw: clean, x: 0, y: 0, nx: 0, ny: 0, isMiss: true };
    }
    // 20 sits straight up (angle 90 deg in standard math coords)
    const angleDeg = 90 - sectorIdx * 18;
    targetAngleRad = (angleDeg * Math.PI) / 180;

    // Canonical radius ratio matching the drawn castle dartboard rings
    const radius = prefix === 'D' ? 0.92 : prefix === 'T' ? 0.59 : 0.755;
    baseNx = Math.cos(targetAngleRad) * radius;
    baseNy = Math.sin(targetAngleRad) * radius;
  }

  // Refine with live Autodarts camera coordinates only when direction matches the parsed wedge,
  // and clamp radial distance strictly inside that segment's drawn ring for rock-solid visual accuracy.
  let finalNx = baseNx;
  let finalNy = baseNy;
  if (coords && Number.isFinite(coords.x) && Number.isFinite(coords.y)) {
    const mag = Math.hypot(coords.x, coords.y);
    if (isBull && mag <= 0.2) {
      const targetMag = prefix === 'D' ? Math.min(mag, 0.038) : Math.max(0.052, Math.min(mag, 0.098));
      if (mag > 0.001) {
        finalNx = (coords.x / mag) * targetMag;
        finalNy = (coords.y / mag) * targetMag;
      } else {
        finalNx = baseNx;
        finalNy = baseNy;
      }
    } else if (!isBull && mag >= 0.06 && mag <= 1.08) {
      const dot = (coords.x * Math.cos(targetAngleRad) + coords.y * Math.sin(targetAngleRad)) / mag;
      // Within ~19 deg of parsed wedge center -> trust exact sub-wedge direction & ring position
      if (dot > 0.94) {
        let clampedMag = mag;
        if (prefix === 'D') {
          clampedMag = Math.max(0.87, Math.min(mag, 0.98));
        } else if (prefix === 'T') {
          clampedMag = Math.max(0.535, Math.min(mag, 0.645));
        } else {
          // Single covers inner single (0.12..0.51) and outer single (0.67..0.84)
          clampedMag = mag < 0.59
            ? Math.max(0.13, Math.min(mag, 0.505))
            : Math.max(0.675, Math.min(mag, 0.84));
        }
        finalNx = (coords.x / mag) * clampedMag;
        finalNy = (coords.y / mag) * clampedMag;
      }
    }
  }

  return {
    raw: clean,
    nx: finalNx,
    ny: finalNy,
    x: CASTLE_BOARD_CENTER_X + finalNx * CASTLE_BOARD_RADIUS,
    y: CASTLE_BOARD_CENTER_Y + finalNy * CASTLE_BOARD_RADIUS,
    isMiss: false,
  };
}

/** Reverse-map a click on the translucent dartboard plane into a realistic dart notation */
export function boardLocalToSegment(nx: number, ny: number): string {
  const r = Math.hypot(nx, ny);
  if (r > 1.0) return 'MISS';
  if (r <= 0.045) return 'BULL';
  if (r <= 0.105) return '25';
  const angleDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
  const cwFromTop = ((90 - angleDeg) % 360 + 360) % 360;
  const idx = Math.floor((cwFromTop + 9) / 18) % 20;
  const num = BOARD_ORDER[idx];
  if (r >= 0.855) return `D${num}`;
  if (r >= 0.525 && r <= 0.655) return `T${num}`;
  return `S${num}`;
}

// ---------- GAME STATE MACHINE ----------

export interface CastlePlayerInput {
  id: string;
  username: string;
  avatar_url?: string;
}

export interface CastlePlayerState {
  id: string;
  username: string;
  avatar_url?: string;
  totalScore: number;
  levelScores: Record<number, number>;
  bestSingleShot: number;
  /** Darts thrown in the current 3-dart visit (0..3) */
  currentTurnDarts: number;
  /** Total darts thrown on this level across visits (0..9) */
  totalLevelDarts: number;
  currentLevelScore: number;
  clearedCurrentLevel: boolean;
}

export type CastlePhase = 'PLAY' | 'LEVEL_CLEAR' | 'MATCH_COMPLETE';

export interface CastleGameState {
  phase: CastlePhase;
  players: CastlePlayerState[];
  /** Active level (1..5) and player index */
  currentLevel: number;
  activePlayerIndex: number;
  /** Incrementing key tells the 3D stage when to rebuild a fresh copy of the castle */
  castleInstanceKey: number;
  /** True when the dartboard is full (3 darts) or the player finished their level attempt */
  needsTakeout: boolean;
  /** True when the player crushed the castle or used all 9 darts on this level */
  levelFinished: boolean;
  lastShotSummary: {
    score: number;
    chain: number;
    barrels: number;
    blocks: number;
    destroyedPct: number;
    clearedBonus: boolean;
    hitDartCap: boolean;
    rawSegment: string;
  } | null;
}

export function createCastleGameState(squad: CastlePlayerInput[]): CastleGameState {
  const players: CastlePlayerState[] = squad.map((p) => ({
    id: p.id,
    username: p.username,
    avatar_url: p.avatar_url,
    totalScore: 0,
    levelScores: {},
    bestSingleShot: 0,
    currentTurnDarts: 0,
    totalLevelDarts: 0,
    currentLevelScore: 0,
    clearedCurrentLevel: false,
  }));

  return {
    phase: 'PLAY',
    players,
    currentLevel: 1,
    activePlayerIndex: 0,
    castleInstanceKey: 1,
    needsTakeout: false,
    levelFinished: false,
    lastShotSummary: null,
  };
}

export function cloneCastleGameState(state: CastleGameState): CastleGameState {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      levelScores: { ...p.levelScores },
    })),
    lastShotSummary: state.lastShotSummary ? { ...state.lastShotSummary } : null,
  };
}

export function getStandings(players: CastlePlayerState[]): CastlePlayerState[] {
  return [...players].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.bestSingleShot !== a.bestSingleShot) return b.bestSingleShot - a.bestSingleShot;
    return a.username.localeCompare(b.username);
  });
}

export function applyCastleShotResult(
  prev: CastleGameState,
  payload: {
    shotScore: number;
    chainCount: number;
    barrelsBlown: number;
    blocksAffected: number;
    destroyedPct: number;
    rawSegment: string;
  }
): CastleGameState {
  const next = cloneCastleGameState(prev);
  const player = next.players[next.activePlayerIndex];
  if (!player || next.phase !== 'PLAY') return next;

  const clearedNow =
    !player.clearedCurrentLevel && payload.destroyedPct >= CASTLE_CLEAR_THRESHOLD;
  const clearBonus = clearedNow ? CASTLE_CLEAR_BONUS : 0;

  const totalThisShot = Math.max(0, Math.round(payload.shotScore + clearBonus));

  player.currentTurnDarts += 1;
  player.totalLevelDarts += 1;
  player.currentLevelScore += totalThisShot;
  player.totalScore += totalThisShot;
  player.levelScores[next.currentLevel] = player.currentLevelScore;
  if (clearedNow) {
    player.clearedCurrentLevel = true;
  }
  if (totalThisShot > player.bestSingleShot) {
    player.bestSingleShot = totalThisShot;
  }

  const hitDartCap = player.totalLevelDarts >= CASTLE_MAX_DARTS_PER_LEVEL;

  next.lastShotSummary = {
    score: totalThisShot,
    chain: payload.chainCount,
    barrels: payload.barrelsBlown,
    blocks: payload.blocksAffected,
    destroyedPct: payload.destroyedPct,
    clearedBonus: clearBonus > 0,
    hitDartCap,
    rawSegment: payload.rawSegment,
  };

  if (clearedNow || hitDartCap) {
    next.levelFinished = true;
    next.needsTakeout = true;
  } else if (player.currentTurnDarts >= CASTLE_DARTS_PER_TURN) {
    next.needsTakeout = true;
  }

  return next;
}

/**
 * Advances after a takeout (or manual Next click):
 * - If the player has NOT destroyed the castle and still has darts left (< 9),
 *   keep the exact same player & damaged castle for their next 3-dart visit.
 * - Once the castle is destroyed OR 9 darts are used:
 *   - Next player gets a freshly rebuilt copy of the same level's castle.
 *   - After all players finish this level, advances to the next level (or podium after Level 5).
 */
export function advanceCastleTurn(
  prev: CastleGameState,
  options?: { forceNextPlayer?: boolean }
): CastleGameState {
  const next = cloneCastleGameState(prev);
  if (next.phase === 'MATCH_COMPLETE') return next;

  const currentPlayer = next.players[next.activePlayerIndex];
  const shouldFinishPlayer =
    prev.levelFinished ||
    Boolean(options?.forceNextPlayer) ||
    !currentPlayer ||
    currentPlayer.totalLevelDarts >= CASTLE_MAX_DARTS_PER_LEVEL;

  if (!shouldFinishPlayer && currentPlayer) {
    // Keep attacking the same damaged castle for the next 3-dart visit!
    currentPlayer.currentTurnDarts = 0;
    next.needsTakeout = false;
    next.levelFinished = false;
    next.lastShotSummary = null;
    next.phase = 'PLAY';
    return next;
  }

  if (currentPlayer) {
    currentPlayer.levelScores[next.currentLevel] = currentPlayer.currentLevelScore;
    currentPlayer.currentTurnDarts = 0;
    currentPlayer.totalLevelDarts = 0;
    currentPlayer.currentLevelScore = 0;
    currentPlayer.clearedCurrentLevel = false;
  }

  next.needsTakeout = false;
  next.levelFinished = false;
  next.lastShotSummary = null;

  // Next player on a fresh copy of this level's castle
  if (next.activePlayerIndex + 1 < next.players.length) {
    next.activePlayerIndex += 1;
    next.castleInstanceKey += 1;
    next.phase = 'PLAY';
    return next;
  }

  // Everyone finished this level! Advance to the next level
  if (next.currentLevel < CASTLE_TOTAL_LEVELS) {
    next.currentLevel += 1;
    next.activePlayerIndex = 0;
    next.castleInstanceKey += 1;
    next.phase = 'LEVEL_CLEAR';
    return next;
  }

  next.phase = 'MATCH_COMPLETE';
  return next;
}
