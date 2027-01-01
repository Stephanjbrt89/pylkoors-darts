// lib/engines/puttPutt.ts

export type PuttPuttDifficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type PuttPuttHoleCount = 5 | 10 | 15 | 20;

export const PUTT_PUTT_HOLE_COUNTS: readonly PuttPuttHoleCount[] = [5, 10, 15, 20];
export const PUTT_PUTT_MAX_STROKES = 9;
export const PUTT_PUTT_DARTS_PER_TURN = 3;

export const COURSE_WIDTH = 1000;
export const COURSE_HEIGHT = 560;
export const BALL_RADIUS = 10;

export const DARTBOARD_ORDER = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

export const PLAYER_BALL_COLORS = [
  '#FF4D4F', // Coral red
  '#38BDF8', // Sky blue
  '#FACC15', // Sunny gold
  '#C084FC', // Arcade violet
] as const;

export interface Point2D {
  x: number;
  y: number;
}

export interface SandTrap {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation?: number;
}

export interface WallObstacle {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
  kind?: 'rail' | 'rock';
}

export interface RockProp {
  x: number;
  y: number;
  r: number;
}

export interface BoosterPad {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number; // radians
  accel: number; // u/s^2
  minSpeed: number;
}

export interface ConveyorBelt {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number; // radians direction of flow
  force: number; // u/s^2
}

export interface Slingshot {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kickSpeed: number;
}

export interface Bumper {
  x: number;
  y: number;
  radius: number;
  bounceSpeed: number;
}

export interface Spinner {
  x: number;
  y: number;
  length: number; // total bar length
  thickness: number;
  angularSpeed: number; // rad/s
  initialAngle: number;
}

export interface PuttPuttCourse {
  id: string;
  name: string;
  skyTheme: 'day' | 'golden';
  par: number;
  polygon: Point2D[];
  tee: Point2D;
  cup: Point2D;
  sandtraps: SandTrap[];
  walls: WallObstacle[];
  rocks: RockProp[];
  boosters: BoosterPad[];
  belts: ConveyorBelt[];
  slingshots: Slingshot[];
  bumpers: Bumper[];
  spinners: Spinner[];
  /** Hint line displayed on the top-right badge */
  tip: string;
  /** Decorative wildflowers/bushes along the outer rim (purely visual) */
  flowers?: Point2D[];
}

export interface DifficultyConfig {
  label: string;
  summary: string;
  cupRadius: number;
  maxCaptureSpeed: number;
  turfDecel: number;
  sandDecel: number;
  wallRestitution: number;
}

export const PUTT_PUTT_DIFFICULTIES: Record<PuttPuttDifficulty, DifficultyConfig> = {
  EASY: {
    label: 'Easy',
    summary: 'Wide, obstacle-free fairways and forgiving putts.',
    cupRadius: 24,
    maxCaptureSpeed: 640,
    turfDecel: 280,
    sandDecel: 850,
    wallRestitution: 0.82,
  },
  MEDIUM: {
    label: 'Medium',
    summary: 'About half the holes can be sunk in one throw.',
    cupRadius: 19,
    maxCaptureSpeed: 420,
    turfDecel: 290,
    sandDecel: 980,
    wallRestitution: 0.84,
  },
  HARD: {
    label: 'Hard',
    summary: 'Tighter shots and tricks. Only two holes allow a hole in one.',
    cupRadius: 16,
    maxCaptureSpeed: 315,
    turfDecel: 295,
    sandDecel: 1080,
    wallRestitution: 0.86,
  },
};

export const PUTT_PUTT_MAX_SPEED = 790;
// Official WDF steel-tip dartboard normalized radii (relative to outer Double wire = 1.0, 170mm)
export const BOARD_R_DBULL = 0.0374;
export const BOARD_R_OBULL = 0.0941;
export const BOARD_R_INNER_MAX = 0.5824;
export const BOARD_R_TRIPLE_MID = 0.6059;
export const BOARD_R_OUTER_MIN = 0.6294;
export const BOARD_R_OUTER_MAX = 0.9529;

export interface ShotVector {
  raw: string;
  angle: number; // radians (canvas space: +X right, +Y down)
  speed: number; // u/s
  powerLabel: string;
  ring: ShotRing;
  powerPct: number; // 0..100 for TV power bar
  estDistance: number; // estimated flat-turf roll distance in course units
  /** Normalized dartboard impact position for visual pin (+X right, +Y down) */
  boardCoords?: { nx: number; ny: number };
  isMiss: boolean;
}

export type ShotRing = 'MISS' | 'DBULL' | 'OBULL' | 'INNER' | 'OUTER' | 'TRIPLE' | 'DOUBLE';

export function ringToSpeed(ring: ShotRing): { speed: number; label: string } {
  switch (ring) {
    case 'DBULL':
      return { speed: 175, label: 'Tap Putt' };
    case 'OBULL':
      return { speed: 295, label: 'Soft Putt' };
    case 'INNER':
      return { speed: 430, label: 'Medium Putt' };
    case 'OUTER':
      return { speed: 560, label: 'Firm Roll' };
    case 'TRIPLE':
      return { speed: 680, label: 'Power Drive' };
    case 'DOUBLE':
      return { speed: 790, label: 'Max Drive' };
    default:
      return { speed: 0, label: 'Whiff' };
  }
}

export function estimateFlatRollDistance(speed: number, difficulty: PuttPuttDifficulty = 'MEDIUM'): number {
  const decel = PUTT_PUTT_DIFFICULTIES[difficulty].turfDecel;
  return (speed * speed) / (2 * decel);
}

/** Smoothly maps a distance (course units) to initial speed for a given difficulty */
function speedForDistance(dist: number, difficulty: PuttPuttDifficulty = 'MEDIUM'): number {
  const decel = PUTT_PUTT_DIFFICULTIES[difficulty].turfDecel;
  return Math.sqrt(Math.max(0, 2 * decel * dist));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function speedToPowerPct(speed: number): number {
  if (speed <= 0) return 0;
  return Math.round(clamp01(speed / PUTT_PUTT_MAX_SPEED) * 100);
}

function getRingLabel(ring: ShotRing): string {
  switch (ring) {
    case 'DBULL':
      return 'Tap Putt';
    case 'OBULL':
      return 'Soft Putt';
    case 'INNER':
      return 'Medium Putt';
    case 'OUTER':
      return 'Firm Roll';
    case 'TRIPLE':
      return 'Power Drive';
    case 'DOUBLE':
      return 'Max Drive';
    default:
      return 'Whiff';
  }
}

export function getCanonicalBoardCoords(angle: number, ring: ShotRing): { nx: number; ny: number } {
  let r = 0;
  if (ring === 'DBULL') r = 0;
  else if (ring === 'OBULL') r = 0.068;
  else if (ring === 'INNER') r = 0.34;
  else if (ring === 'TRIPLE') r = BOARD_R_TRIPLE_MID;
  else if (ring === 'OUTER') r = 0.79;
  else if (ring === 'DOUBLE') r = 0.965;
  return { nx: Math.cos(angle) * r, ny: Math.sin(angle) * r };
}

/**
 * Normalizes incoming Autodarts camera coordinates into canvas unit-circle space (+X right, +Y down)
 * while strictly validating direction against the parsed segment wedge center.
 * Handles both real Autodarts Pi (+Y up) and synthetic fallback (+Y down) seamlessly.
 */
function orientCoordsToWedge(
  coords: { x: number; y: number } | null | undefined,
  wedgeCenterAngle: number,
  isBull: boolean
): { nx: number; ny: number; r: number } | null {
  if (!coords || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return null;
  let cx = coords.x;
  let cy = coords.y;
  let mag = Math.hypot(cx, cy);

  // Guard against unnormalized millimeter payloads (0..170 mm steel-tip radius)
  if (mag > 1.25 && mag <= 215) {
    cx /= 170;
    cy /= 170;
    mag = Math.hypot(cx, cy);
  }
  if (mag > 1.2) return null;

  if (isBull) {
    if (mag > 0.22) return null;
    // Real Autodarts Pi uses +Y up -> canvas +Y down
    return { nx: cx, ny: -cy, r: mag };
  }

  if (mag < 0.06) return null;
  const dirX = Math.cos(wedgeCenterAngle);
  const dirY = Math.sin(wedgeCenterAngle);

  // Primary: real Autodarts Pi coordinate system (+Y up -> canvas -y)
  const piDot = (cx * dirX + -cy * dirY) / mag;
  if (piDot > 0.945) {
    return { nx: cx, ny: -cy, r: mag };
  }

  // Fallback: synthetic / canvas coordinate system (+Y down -> canvas +y)
  const canvasDot = (cx * dirX + cy * dirY) / mag;
  if (canvasDot > 0.945) {
    return { nx: cx, ny: cy, r: mag };
  }

  return null;
}

/** Smooth angular difference (wrapped to [-PI, PI]) */
function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dartSegmentToShot(segment: string, ringOverride?: ShotRing): ShotVector {
  const clean = (segment || '').trim().toUpperCase();
  if (!clean || clean === 'MISS' || clean === 'OUT' || clean === '0' || clean === 'M' || /^M\d+$/.test(clean)) {
    return {
      raw: 'MISS',
      angle: 0,
      speed: 0,
      powerLabel: 'Whiff',
      ring: 'MISS',
      powerPct: 0,
      estDistance: 0,
      isMiss: true,
    };
  }

  // Bullseye defaults toward left until getShotVectorForBall aims straight at the cup
  if (clean === 'BULL' || clean === 'DBULL' || clean === 'D25' || clean === '50' || clean === 'BULLSEYE') {
    const p = ringToSpeed('DBULL');
    return {
      raw: 'BULL',
      angle: Math.PI,
      speed: p.speed,
      powerLabel: p.label,
      ring: 'DBULL',
      powerPct: speedToPowerPct(p.speed),
      estDistance: estimateFlatRollDistance(p.speed, 'MEDIUM'),
      boardCoords: { nx: 0, ny: 0 },
      isMiss: false,
    };
  }
  if (clean === '25' || clean === 'SBULL' || clean === 'OBULL' || clean === 'S25') {
    const p = ringToSpeed('OBULL');
    return {
      raw: '25',
      angle: Math.PI,
      speed: p.speed,
      powerLabel: p.label,
      ring: 'OBULL',
      powerPct: speedToPowerPct(p.speed),
      estDistance: estimateFlatRollDistance(p.speed, 'MEDIUM'),
      boardCoords: { nx: 0, ny: -0.068 },
      isMiss: false,
    };
  }

  const prefix = clean.charAt(0);
  let mult: 1 | 2 | 3 = 1;
  let numStr = clean;
  if (prefix === 'T' || prefix === 'D' || prefix === 'S') {
    mult = prefix === 'T' ? 3 : prefix === 'D' ? 2 : 1;
    numStr = clean.slice(1);
  }
  const num = parseInt(numStr, 10);
  const idx = DARTBOARD_ORDER.indexOf(num as (typeof DARTBOARD_ORDER)[number]);
  if (idx === -1) {
    return {
      raw: 'MISS',
      angle: 0,
      speed: 0,
      powerLabel: 'Whiff',
      ring: 'MISS',
      powerPct: 0,
      estDistance: 0,
      isMiss: true,
    };
  }

  // Standard dartboard angle in canvas space: 20 is at top (-PI/2), clockwise 18° per wedge
  const angle = ((-90 + idx * 18) * Math.PI) / 180;
  let ring: ShotRing = mult === 3 ? 'TRIPLE' : mult === 2 ? 'DOUBLE' : 'INNER';
  if (ringOverride && ringOverride !== 'MISS' && ringOverride !== 'DBULL' && ringOverride !== 'OBULL') {
    ring = ringOverride;
  }
  const p = ringToSpeed(ring);
  const raw = `${mult === 3 ? 'T' : mult === 2 ? 'D' : 'S'}${num}`;
  return {
    raw,
    angle,
    speed: p.speed,
    powerLabel: p.label,
    ring,
    powerPct: speedToPowerPct(p.speed),
    estDistance: estimateFlatRollDistance(p.speed, 'MEDIUM'),
    boardCoords: getCanonicalBoardCoords(angle, ring),
    isMiss: false,
  };
}

export function getShotVectorForBall(
  segment: string,
  ball: Point2D,
  cup: Point2D,
  ringOverride?: ShotRing,
  coords?: { x: number; y: number } | null,
  difficulty: PuttPuttDifficulty = 'MEDIUM'
): ShotVector {
  const base = dartSegmentToShot(segment, ringOverride);
  if (base.isMiss) return base;

  // Soft bull putts roll gently straight toward the hole — super rewarding and intuitive.
  // For very close tap-ins (< 44px), ease DBULL speed down so a dead-center tap drops cleanly.
  if (base.raw === 'BULL' || base.raw === '25') {
    const dx = cup.x - ball.x;
    const dy = cup.y - ball.y;
    const distToCup = Math.hypot(dx, dy);
    const angle = distToCup > 0.5 ? Math.atan2(dy, dx) : base.angle;
    let speed = base.speed;
    if (base.raw === 'BULL' && distToCup < 44) {
      speed = Math.max(95, Math.min(base.speed, speedForDistance(distToCup + 14, difficulty)));
    } else if (base.raw === '25' && distToCup < 95 && distToCup > 25) {
      speed = Math.max(150, Math.min(base.speed, speedForDistance(distToCup + 26, difficulty)));
    }
    const oriented = orientCoordsToWedge(coords, angle, true);
    return {
      ...base,
      angle,
      speed,
      powerPct: speedToPowerPct(speed),
      estDistance: estimateFlatRollDistance(speed, difficulty),
      boardCoords: oriented ? { nx: oriented.nx, ny: oriented.ny } : base.boardCoords,
    };
  }

  // Refine direction & smooth single-ring power using physical Autodarts camera coordinates
  const oriented = orientCoordsToWedge(coords, base.angle, false);
  if (!oriented) {
    return {
      ...base,
      estDistance: estimateFlatRollDistance(base.speed, difficulty),
    };
  }

  // Intra-wedge angle refinement clamped tightly inside the hit wedge (±8.2° of center)
  const rawAngle = Math.atan2(oriented.ny, oriented.nx);
  const delta = wrapAngleDiff(rawAngle, base.angle);
  const maxOffset = (8.2 * Math.PI) / 180;
  const refinedAngle = base.angle + Math.max(-maxOffset, Math.min(maxOffset, delta));

  let ring: ShotRing = base.ring;
  let speed = base.speed;
  let pinRadius = oriented.r;

  if (base.raw.startsWith('S')) {
    if (ringOverride === 'INNER' || ringOverride === 'OUTER') {
      ring = ringOverride;
    } else {
      // Exact steel-tip triple-wire center (0.6059) instead of the old biased 0.56 threshold
      ring = oriented.r >= BOARD_R_TRIPLE_MID ? 'OUTER' : 'INNER';
    }

    if (ring === 'INNER') {
      // Smooth continuous stopping distance across Inner Single: ~185px (near bull) -> ~435px (near triple)
      const t = clamp01((oriented.r - BOARD_R_OBULL) / (BOARD_R_INNER_MAX - BOARD_R_OBULL));
      const targetDist = 185 + t * (435 - 185);
      speed = speedForDistance(targetDist, difficulty);
      pinRadius = BOARD_R_OBULL + t * (BOARD_R_INNER_MAX - BOARD_R_OBULL);
    } else {
      // Smooth continuous stopping distance across Outer Single: ~470px (outside triple) -> ~710px (inside double)
      const t = clamp01((oriented.r - BOARD_R_OUTER_MIN) / (BOARD_R_OUTER_MAX - BOARD_R_OUTER_MIN));
      const targetDist = 470 + t * (710 - 470);
      speed = speedForDistance(targetDist, difficulty);
      pinRadius = BOARD_R_OUTER_MIN + t * (BOARD_R_OUTER_MAX - BOARD_R_OUTER_MIN);
    }
  } else if (base.raw.startsWith('T')) {
    ring = 'TRIPLE';
    pinRadius = BOARD_R_TRIPLE_MID;
  } else if (base.raw.startsWith('D')) {
    ring = 'DOUBLE';
    pinRadius = 0.965;
  }

  return {
    ...base,
    angle: refinedAngle,
    speed,
    ring,
    powerLabel: getRingLabel(ring),
    powerPct: speedToPowerPct(speed),
    estDistance: estimateFlatRollDistance(speed, difficulty),
    boardCoords: {
      nx: Math.cos(refinedAngle) * pinRadius,
      ny: Math.sin(refinedAngle) * pinRadius,
    },
  };
}

export function getAllPlayableDartSegments(): string[] {
  const segs: string[] = ['BULL', '25'];
  for (const n of DARTBOARD_ORDER) {
    segs.push(`S${n}`, `T${n}`, `D${n}`);
  }
  return segs;
}

export interface PhysicsEvent {
  type: 'wall' | 'bumper' | 'slingshot' | 'spinner' | 'sand' | 'booster' | 'belt' | 'lip_skip' | 'cup';
  x: number;
  y: number;
  speed: number;
  id?: number;
}

export interface BallSimulationState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  elapsed: number;
  inSand: boolean;
  inCup: boolean;
  skippedCup: boolean;
  hitBumper: boolean;
  hitSlingshot: boolean;
  hitSpinner: boolean;
  hitBooster: boolean;
  hitBelt: boolean;
  hitSand: boolean;
  wallBounces: number;
  lipCooldown: number;
  bumperCooldowns: Record<number, number>;
  slingCooldowns: Record<number, number>;
  boosterCooldowns: Record<number, number>;
}

export function createInitialBallSim(x: number, y: number, vx: number, vy: number): BallSimulationState {
  return {
    x,
    y,
    vx,
    vy,
    elapsed: 0,
    inSand: false,
    inCup: false,
    skippedCup: false,
    hitBumper: false,
    hitSlingshot: false,
    hitSpinner: false,
    hitBooster: false,
    hitBelt: false,
    hitSand: false,
    wallBounces: 0,
    lipCooldown: 0,
    bumperCooldowns: {},
    slingCooldowns: {},
    boosterCooldowns: {},
  };
}

function pointToSegmentClosest(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    return { cx: x1, cy: y1, distSq: (px - x1) ** 2 + (py - y1) ** 2, t: 0 };
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return { cx, cy, distSq: ex * ex + ey * ey, t };
}

export function isPointInPolygon(px: number, py: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointInRotatedRect(px: number, py: number, rx: number, ry: number, w: number, h: number, angle: number): boolean {
  const dx = px - rx;
  const dy = py - ry;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= w * 0.5 && Math.abs(ly) <= h * 0.5;
}

function isPointInSand(px: number, py: number, s: SandTrap): boolean {
  const dx = px - s.x;
  const dy = py - s.y;
  const rot = s.rotation || 0;
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return (lx * lx) / (s.rx * s.rx) + (ly * ly) / (s.ry * s.ry) <= 1;
}

function collideWithSegment(
  sim: BallSimulationState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minDist: number,
  restitution: number,
  minBounceSpeed = 0
): boolean {
  const closest = pointToSegmentClosest(sim.x, sim.y, x1, y1, x2, y2);
  if (closest.distSq >= minDist * minDist) return false;

  const dist = Math.sqrt(closest.distSq);
  let nx = 0;
  let ny = -1;
  if (dist > 1e-5) {
    nx = (sim.x - closest.cx) / dist;
    ny = (sim.y - closest.cy) / dist;
  } else {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const sLen = Math.hypot(sx, sy) || 1;
    nx = -sy / sLen;
    ny = sx / sLen;
  }

  // Push ball out of overlap
  const overlap = minDist - dist;
  sim.x += nx * (overlap + 0.15);
  sim.y += ny * (overlap + 0.15);

  const vn = sim.vx * nx + sim.vy * ny;
  if (vn < 0) {
    const newVn = Math.max(-vn * restitution, minBounceSpeed);
    const tx = -ny;
    const ty = nx;
    const vt = sim.vx * tx + sim.vy * ty;
    sim.vx = nx * newVn + tx * vt;
    sim.vy = ny * newVn + ty * vt;
    return true;
  } else if (minBounceSpeed > 0 && vn < minBounceSpeed * 0.5) {
    sim.vx += nx * (minBounceSpeed - vn);
    sim.vy += ny * (minBounceSpeed - vn);
    return true;
  }
  return false;
}

/**
 * Advances the ball simulation by dt seconds using deterministic sub-steps.
 * Returns { settled, events } so both real-time canvas rendering and headless
 * verification scripts share the exact same physics.
 */
export function stepBallSimulation(
  sim: BallSimulationState,
  course: PuttPuttCourse,
  difficulty: PuttPuttDifficulty,
  dt: number
): { settled: boolean; events: PhysicsEvent[] } {
  const cfg = PUTT_PUTT_DIFFICULTIES[difficulty];
  const events: PhysicsEvent[] = [];
  if (sim.inCup) return { settled: true, events };

  const substeps = 4;
  const subDt = dt / substeps;

  for (let s = 0; s < substeps; s++) {
    sim.elapsed += subDt;
    if (sim.lipCooldown > 0) sim.lipCooldown -= subDt;
    for (const k of Object.keys(sim.bumperCooldowns)) {
      const idx = Number(k);
      sim.bumperCooldowns[idx] = Math.max(0, sim.bumperCooldowns[idx] - subDt);
    }
    for (const k of Object.keys(sim.slingCooldowns)) {
      const idx = Number(k);
      sim.slingCooldowns[idx] = Math.max(0, sim.slingCooldowns[idx] - subDt);
    }
    for (const k of Object.keys(sim.boosterCooldowns)) {
      const idx = Number(k);
      sim.boosterCooldowns[idx] = Math.max(0, sim.boosterCooldowns[idx] - subDt);
    }

    // Move
    sim.x += sim.vx * subDt;
    sim.y += sim.vy * subDt;

    // 1. Check conveyor belts
    for (const belt of course.belts) {
      if (isPointInRotatedRect(sim.x, sim.y, belt.x, belt.y, belt.width, belt.height, belt.angle)) {
        sim.vx += Math.cos(belt.angle) * belt.force * subDt;
        sim.vy += Math.sin(belt.angle) * belt.force * subDt;
        if (!sim.hitBelt) {
          sim.hitBelt = true;
          events.push({ type: 'belt', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy) });
        }
      }
    }

    // 2. Check booster pads
    for (let bi = 0; bi < course.boosters.length; bi++) {
      const b = course.boosters[bi];
      if (isPointInRotatedRect(sim.x, sim.y, b.x, b.y, b.width, b.height, b.angle)) {
        const dirX = Math.cos(b.angle);
        const dirY = Math.sin(b.angle);
        sim.vx += dirX * b.accel * subDt;
        sim.vy += dirY * b.accel * subDt;
        const proj = sim.vx * dirX + sim.vy * dirY;
        if (proj < b.minSpeed) {
          sim.vx += dirX * (b.minSpeed - proj) * 0.4;
          sim.vy += dirY * (b.minSpeed - proj) * 0.4;
        }
        if ((sim.boosterCooldowns[bi] || 0) <= 0) {
          sim.boosterCooldowns[bi] = 0.35;
          sim.hitBooster = true;
          events.push({ type: 'booster', x: b.x, y: b.y, speed: Math.hypot(sim.vx, sim.vy), id: bi });
        }
      }
    }

    // 3. Check sandtraps
    const nowInSand = course.sandtraps.some((st) => isPointInSand(sim.x, sim.y, st));
    if (nowInSand && !sim.inSand) {
      sim.hitSand = true;
      events.push({ type: 'sand', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy) });
    }
    sim.inSand = nowInSand;

    // 4. Rolling friction
    const speed = Math.hypot(sim.vx, sim.vy);
    if (speed > 0.01) {
      const decel = sim.inSand ? cfg.sandDecel : cfg.turfDecel;
      const newSpeed = Math.max(0, speed - decel * subDt);
      const scale = newSpeed / speed;
      sim.vx *= scale;
      sim.vy *= scale;
    }

    // Cap absurd velocity from stacked boosters/bumpers
    const postSpeed = Math.hypot(sim.vx, sim.vy);
    if (postSpeed > 1150) {
      const k = 1150 / postSpeed;
      sim.vx *= k;
      sim.vy *= k;
    }

    // 5. Perimeter island polygon walls
    const poly = course.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (collideWithSegment(sim, a.x, a.y, b.x, b.y, BALL_RADIUS, cfg.wallRestitution)) {
        sim.wallBounces++;
        events.push({ type: 'wall', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy) });
      }
    }

    // Safety pull-in if ball somehow escaped polygon corner
    if (!isPointInPolygon(sim.x, sim.y, poly)) {
      let bestDistSq = Infinity;
      let bestCx = course.tee.x;
      let bestCy = course.tee.y;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const c = pointToSegmentClosest(sim.x, sim.y, a.x, a.y, b.x, b.y);
        if (c.distSq < bestDistSq) {
          bestDistSq = c.distSq;
          bestCx = c.cx;
          bestCy = c.cy;
        }
      }
      // Pull slightly toward course center
      const cx = (course.tee.x + course.cup.x) * 0.5;
      const cy = (course.tee.y + course.cup.y) * 0.5;
      const dx = cx - bestCx;
      const dy = cy - bestCy;
      const d = Math.hypot(dx, dy) || 1;
      sim.x = bestCx + (dx / d) * (BALL_RADIUS + 2);
      sim.y = bestCy + (dy / d) * (BALL_RADIUS + 2);
    }

    // 6. Interior walls
    for (const w of course.walls) {
      const minDist = BALL_RADIUS + (w.thickness || 10) * 0.5;
      if (collideWithSegment(sim, w.x1, w.y1, w.x2, w.y2, minDist, cfg.wallRestitution)) {
        sim.wallBounces++;
        events.push({ type: 'wall', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy) });
      }
    }

    // 7. Decorative rock obstacles (solid circular rebounds)
    for (const rk of course.rocks) {
      const dx = sim.x - rk.x;
      const dy = sim.y - rk.y;
      const dist = Math.hypot(dx, dy);
      const minDist = BALL_RADIUS + rk.r;
      if (dist < minDist) {
        const nx = dist > 1e-4 ? dx / dist : 1;
        const ny = dist > 1e-4 ? dy / dist : 0;
        sim.x = rk.x + nx * (minDist + 0.15);
        sim.y = rk.y + ny * (minDist + 0.15);
        const vn = sim.vx * nx + sim.vy * ny;
        if (vn < 0) {
          sim.vx -= (1 + cfg.wallRestitution) * vn * nx;
          sim.vy -= (1 + cfg.wallRestitution) * vn * ny;
          sim.wallBounces++;
          events.push({ type: 'wall', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy) });
        }
      }
    }

    // 8. Slingshots (elastic high-kick rails)
    for (let si = 0; si < course.slingshots.length; si++) {
      const sl = course.slingshots[si];
      const hit = collideWithSegment(sim, sl.x1, sl.y1, sl.x2, sl.y2, BALL_RADIUS + 6, 1.0, sl.kickSpeed);
      if (hit && (sim.slingCooldowns[si] || 0) <= 0) {
        sim.slingCooldowns[si] = 0.16;
        sim.hitSlingshot = true;
        events.push({ type: 'slingshot', x: sim.x, y: sim.y, speed: Math.hypot(sim.vx, sim.vy), id: si });
      }
    }

    // 9. Round pinball bumpers
    for (let bi = 0; bi < course.bumpers.length; bi++) {
      const bmp = course.bumpers[bi];
      const dx = sim.x - bmp.x;
      const dy = sim.y - bmp.y;
      const dist = Math.hypot(dx, dy);
      const minDist = BALL_RADIUS + bmp.radius;
      if (dist < minDist) {
        const nx = dist > 1e-4 ? dx / dist : 1;
        const ny = dist > 1e-4 ? dy / dist : 0;
        sim.x = bmp.x + nx * (minDist + 0.4);
        sim.y = bmp.y + ny * (minDist + 0.4);
        const curSpd = Math.hypot(sim.vx, sim.vy);
        const launch = Math.max(curSpd * 1.05, bmp.bounceSpeed);
        sim.vx = nx * launch;
        sim.vy = ny * launch;
        if ((sim.bumperCooldowns[bi] || 0) <= 0) {
          sim.bumperCooldowns[bi] = 0.12;
          sim.hitBumper = true;
          events.push({ type: 'bumper', x: bmp.x, y: bmp.y, speed: launch, id: bi });
        }
      }
    }

    // 10. Rotating spinners
    for (let spI = 0; spI < course.spinners.length; spI++) {
      const sp = course.spinners[spI];
      const angle = sp.initialAngle + sp.angularSpeed * sim.elapsed;
      const half = sp.length * 0.5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const x1 = sp.x - cos * half;
      const y1 = sp.y - sin * half;
      const x2 = sp.x + cos * half;
      const y2 = sp.y + sin * half;
      const minDist = BALL_RADIUS + sp.thickness * 0.5;
      const closest = pointToSegmentClosest(sim.x, sim.y, x1, y1, x2, y2);
      if (closest.distSq < minDist * minDist) {
        const dist = Math.sqrt(closest.distSq);
        const nx = dist > 1e-4 ? (sim.x - closest.cx) / dist : -sin;
        const ny = dist > 1e-4 ? (sim.y - closest.cy) / dist : cos;
        sim.x += nx * (minDist - dist + 0.35);
        sim.y += ny * (minDist - dist + 0.35);

        // Tangential blade velocity at impact point
        const rx = closest.cx - sp.x;
        const ry = closest.cy - sp.y;
        const bladeVx = -sp.angularSpeed * ry;
        const bladeVy = sp.angularSpeed * rx;
        const relVx = sim.vx - bladeVx;
        const relVy = sim.vy - bladeVy;
        const vn = relVx * nx + relVy * ny;
        if (vn < 0) {
          sim.vx -= 1.85 * vn * nx;
          sim.vy -= 1.85 * vn * ny;
          // Ensure a clean lively deflection
          const spd = Math.hypot(sim.vx, sim.vy);
          if (spd < 240) {
            sim.vx += nx * 160;
            sim.vy += ny * 160;
          }
          sim.hitSpinner = true;
          events.push({ type: 'spinner', x: closest.cx, y: closest.cy, speed: Math.hypot(sim.vx, sim.vy), id: spI });
        }
      }
    }

    // 11. Hole / cup capture & fast-shot lip skip check
    const cdx = course.cup.x - sim.x;
    const cdy = course.cup.y - sim.y;
    const cDist = Math.hypot(cdx, cdy);
    const curSpd = Math.hypot(sim.vx, sim.vy);

    if (cDist <= cfg.cupRadius) {
      if (curSpd <= cfg.maxCaptureSpeed) {
        sim.inCup = true;
        sim.x = course.cup.x;
        sim.y = course.cup.y;
        sim.vx = 0;
        sim.vy = 0;
        events.push({ type: 'cup', x: course.cup.x, y: course.cup.y, speed: curSpd });
        return { settled: true, events };
      } else if (sim.lipCooldown <= 0) {
        // Fast shot skips right across the lip with a tiny deflection wobble!
        sim.skippedCup = true;
        sim.lipCooldown = 0.45;
        const wobble = (cdx >= 0 ? 1 : -1) * 0.08;
        const c = Math.cos(wobble);
        const sn = Math.sin(wobble);
        const nvx = sim.vx * c - sim.vy * sn;
        const nvy = sim.vx * sn + sim.vy * c;
        sim.vx = nvx * 0.94;
        sim.vy = nvy * 0.94;
        events.push({ type: 'lip_skip', x: course.cup.x, y: course.cup.y, speed: curSpd });
      }
    } else if (cDist <= cfg.cupRadius * 1.45 && curSpd > 25 && curSpd < cfg.maxCaptureSpeed * 0.85) {
      // Gentle funnel gravity near the cup rim so slow rolls feel awesome
      const pull = (1 - cDist / (cfg.cupRadius * 1.45)) * 180;
      sim.vx += (cdx / cDist) * pull * subDt;
      sim.vy += (cdy / cDist) * pull * subDt;
    }

    // Settle check
    const finalSpd = Math.hypot(sim.vx, sim.vy);
    const onBelt = course.belts.some((belt) =>
      isPointInRotatedRect(sim.x, sim.y, belt.x, belt.y, belt.width, belt.height, belt.angle)
    );
    if ((finalSpd < 9 && !onBelt) || sim.elapsed >= 7.5) {
      sim.vx = 0;
      sim.vy = 0;
      return { settled: true, events };
    }
  }

  return { settled: false, events };
}

/**
 * Headlessly checks if ANY single legal dart segment from the tee sinks the cup.
 */
export function findWinningOneShotDarts(course: PuttPuttCourse, difficulty: PuttPuttDifficulty): string[] {
  const winners: string[] = [];
  for (const seg of getAllPlayableDartSegments()) {
    const shot = getShotVectorForBall(seg, course.tee, course.cup);
    if (shot.isMiss) continue;
    const sim = createInitialBallSim(
      course.tee.x,
      course.tee.y,
      Math.cos(shot.angle) * shot.speed,
      Math.sin(shot.angle) * shot.speed
    );
    for (let i = 0; i < 460; i++) {
      const res = stepBallSimulation(sim, course, difficulty, 1 / 60);
      if (sim.inCup) {
        winners.push(seg);
        break;
      }
      if (res.settled) break;
    }
  }
  return winners;
}

// ---------- COURSE POLYGON HELPERS ----------

function islandWideStraight(): Point2D[] {
  return [
    { x: 110, y: 175 },
    { x: 890, y: 175 },
    { x: 925, y: 245 },
    { x: 890, y: 365 },
    { x: 110, y: 365 },
    { x: 75, y: 270 },
  ];
}

function islandEmeraldPeaks(): Point2D[] {
  return [
    { x: 110, y: 240 },
    { x: 265, y: 155 },
    { x: 455, y: 195 },
    { x: 645, y: 135 },
    { x: 895, y: 210 },
    { x: 915, y: 315 },
    { x: 785, y: 360 },
    { x: 625, y: 295 },
    { x: 455, y: 350 },
    { x: 240, y: 325 },
    { x: 115, y: 305 },
  ];
}

function islandDoglegUp(): Point2D[] {
  return [
    { x: 120, y: 330 },
    { x: 430, y: 330 },
    { x: 600, y: 165 },
    { x: 880, y: 165 },
    { x: 910, y: 255 },
    { x: 880, y: 345 },
    { x: 660, y: 345 },
    { x: 500, y: 425 },
    { x: 120, y: 425 },
    { x: 85, y: 380 },
  ];
}

function islandDoglegDown(): Point2D[] {
  return [
    { x: 110, y: 155 },
    { x: 505, y: 155 },
    { x: 665, y: 235 },
    { x: 885, y: 235 },
    { x: 915, y: 325 },
    { x: 885, y: 405 },
    { x: 585, y: 405 },
    { x: 425, y: 295 },
    { x: 110, y: 295 },
    { x: 80, y: 225 },
  ];
}

function islandArenaWide(): Point2D[] {
  return [
    { x: 130, y: 145 },
    { x: 870, y: 145 },
    { x: 915, y: 225 },
    { x: 915, y: 355 },
    { x: 870, y: 420 },
    { x: 130, y: 420 },
    { x: 85, y: 355 },
    { x: 85, y: 225 },
  ];
}

function islandSCurve(): Point2D[] {
  return [
    { x: 105, y: 290 },
    { x: 260, y: 150 },
    { x: 500, y: 150 },
    { x: 640, y: 245 },
    { x: 880, y: 210 },
    { x: 915, y: 300 },
    { x: 880, y: 395 },
    { x: 600, y: 410 },
    { x: 430, y: 310 },
    { x: 280, y: 315 },
    { x: 140, y: 400 },
    { x: 95, y: 345 },
  ];
}

function islandDiagonalUp(): Point2D[] {
  return [
    { x: 110, y: 325 },
    { x: 350, y: 230 },
    { x: 680, y: 135 },
    { x: 895, y: 155 },
    { x: 915, y: 250 },
    { x: 850, y: 340 },
    { x: 575, y: 390 },
    { x: 225, y: 425 },
    { x: 95, y: 390 },
  ];
}

function islandHexBowl(): Point2D[] {
  return [
    { x: 185, y: 140 },
    { x: 815, y: 140 },
    { x: 925, y: 280 },
    { x: 815, y: 420 },
    { x: 185, y: 420 },
    { x: 75, y: 280 },
  ];
}

function islandTwinBridge(): Point2D[] {
  return [
    { x: 105, y: 175 },
    { x: 370, y: 175 },
    { x: 460, y: 225 },
    { x: 540, y: 225 },
    { x: 630, y: 165 },
    { x: 895, y: 165 },
    { x: 920, y: 280 },
    { x: 895, y: 395 },
    { x: 630, y: 395 },
    { x: 540, y: 335 },
    { x: 460, y: 335 },
    { x: 370, y: 385 },
    { x: 105, y: 385 },
    { x: 80, y: 280 },
  ];
}

function islandTightCorridor(): Point2D[] {
  return [
    { x: 105, y: 205 },
    { x: 895, y: 205 },
    { x: 920, y: 280 },
    { x: 895, y: 355 },
    { x: 105, y: 355 },
    { x: 80, y: 280 },
  ];
}

function defaultFlowers(poly: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (b.y > 260 || a.y > 260) {
      out.push({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 + 8 });
    }
  }
  return out.slice(0, 6);
}

// ---------- 20 EASY COURSES (wide, obstacle-free, forgiving) ----------
export const EASY_COURSES: PuttPuttCourse[] = [
  {
    id: 'easy-01', name: 'Sunny Tee', skyTheme: 'day', par: 2,
    polygon: islandWideStraight(), tee: { x: 820, y: 270 }, cup: { x: 190, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim 11 to roll straight',
  },
  {
    id: 'easy-02', name: 'Cloud Nine', skyTheme: 'day', par: 2,
    polygon: islandWideStraight(), tee: { x: 185, y: 270 }, cup: { x: 805, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim 6 for a clean straight putt',
  },
  {
    id: 'easy-03', name: 'Emerald Meadow', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 825, y: 280 }, cup: { x: 240, y: 225 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim 14 toward the top left',
  },
  {
    id: 'easy-04', name: 'Breeze Straight', skyTheme: 'day', par: 2,
    polygon: islandWideStraight(), tee: { x: 760, y: 270 }, cup: { x: 380, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Single 11 drops smoothly',
  },
  {
    id: 'easy-05', name: 'Bluebell Ridge', skyTheme: 'day', par: 2,
    polygon: islandHexBowl(), tee: { x: 210, y: 280 }, cup: { x: 790, y: 280 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Wide cushion rails all around',
  },
  {
    id: 'easy-06', name: 'Skyway Lane', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 795, y: 345 }, cup: { x: 225, y: 205 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Follow the diagonal up left',
  },
  {
    id: 'easy-07', name: 'Clover Lawn', skyTheme: 'day', par: 2,
    polygon: islandWideStraight(), tee: { x: 640, y: 270 }, cup: { x: 210, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Smooth green — watch your ring',
  },
  {
    id: 'easy-08', name: 'Meadow Curve', skyTheme: 'golden', par: 3,
    polygon: islandDoglegDown(), tee: { x: 200, y: 220 }, cup: { x: 800, y: 320 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Two easy putts round the bend',
  },
  {
    id: 'easy-09', name: 'Soft Drift', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 220, y: 210 }, cup: { x: 790, y: 350 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Wide fairway — easy approach',
  },
  {
    id: 'easy-10', name: 'Morning Dew', skyTheme: 'day', par: 2,
    polygon: islandHexBowl(), tee: { x: 810, y: 280 }, cup: { x: 210, y: 280 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Try Triple 11 for a big roll',
  },
  {
    id: 'easy-11', name: 'Fairway Arch', skyTheme: 'day', par: 3,
    polygon: islandEmeraldPeaks(), tee: { x: 810, y: 275 }, cup: { x: 200, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Ride the gentle sky ridge',
  },
  {
    id: 'easy-12', name: 'Buttercup Pass', skyTheme: 'golden', par: 3,
    polygon: islandDoglegUp(), tee: { x: 185, y: 375 }, cup: { x: 805, y: 255 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Curve up toward the flag',
  },
  {
    id: 'easy-13', name: 'Pebble Terrace', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 500, y: 370 }, cup: { x: 500, y: 195 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim 20 straight north',
  },
  {
    id: 'easy-14', name: 'Sunbeam Alley', skyTheme: 'golden', par: 2,
    polygon: islandWideStraight(), tee: { x: 190, y: 270 }, cup: { x: 690, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'No hazards — enjoy the roll',
  },
  {
    id: 'easy-15', name: 'Horizon Bowl', skyTheme: 'day', par: 2,
    polygon: islandHexBowl(), tee: { x: 240, y: 205 }, cup: { x: 755, y: 355 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Soft outer bull cleans up putts',
  },
  {
    id: 'easy-16', name: 'Twin Terrace', skyTheme: 'day', par: 3,
    polygon: islandTwinBridge(), tee: { x: 825, y: 280 }, cup: { x: 195, y: 280 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Thread cleanly over the bridge',
  },
  {
    id: 'easy-17', name: 'Zephyr Flat', skyTheme: 'golden', par: 2,
    polygon: islandDiagonalUp(), tee: { x: 195, y: 355 }, cup: { x: 795, y: 215 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim up-right toward the cup',
  },
  {
    id: 'easy-18', name: 'Garden Sweep', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 820, y: 210 }, cup: { x: 215, y: 345 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Aim 16 toward bottom left',
  },
  {
    id: 'easy-19', name: 'Golden Glide', skyTheme: 'golden', par: 3,
    polygon: islandSCurve(), tee: { x: 190, y: 330 }, cup: { x: 805, y: 295 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Smooth S-bend fairway',
  },
  {
    id: 'easy-20', name: 'Cloudtop Crown', skyTheme: 'golden', par: 2,
    polygon: islandHexBowl(), tee: { x: 775, y: 355 }, cup: { x: 235, y: 205 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Final easy island — sink it!',
  },
].map((c): PuttPuttCourse => ({
  ...c,
  skyTheme: c.skyTheme as 'day' | 'golden',
  flowers: defaultFlowers(c.polygon),
}));

// ---------- 20 MEDIUM COURSES (half ace-able, half multi-shot, full toys) ----------
export const MEDIUM_COURSES: PuttPuttCourse[] = [
  // --- ACE-ABLE SET (10 holes designed for clean 1-shot lines) ---
  {
    id: 'med-ace-01', name: 'Emerald Peaks', skyTheme: 'day', par: 2,
    polygon: islandEmeraldPeaks(), tee: { x: 830, y: 280 }, cup: { x: 185, y: 270 },
    sandtraps: [{ x: 675, y: 210, rx: 38, ry: 22, rotation: -0.2 }],
    walls: [],
    rocks: [{ x: 485, y: 245, r: 16 }],
    boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Dodge the sand & boulder',
  },
  {
    id: 'med-ace-02', name: 'Boost Runway', skyTheme: 'day', par: 2,
    polygon: islandWideStraight(), tee: { x: 190, y: 270 }, cup: { x: 780, y: 270 },
    sandtraps: [{ x: 500, y: 205, rx: 62, ry: 24 }],
    walls: [], rocks: [],
    boosters: [{ x: 420, y: 270, width: 120, height: 50, angle: 0, accel: 900, minSpeed: 420 }],
    belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Ride the boost pad straight in',
  },
  {
    id: 'med-ace-03', name: 'Bumper Meadow', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 810, y: 280 }, cup: { x: 205, y: 280 },
    sandtraps: [{ x: 500, y: 380, rx: 60, ry: 22 }],
    walls: [], rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 480, y: 215, radius: 24, bounceSpeed: 480 }, { x: 480, y: 340, radius: 24, bounceSpeed: 480 }],
    spinners: [],
    tip: 'Thread right between the bumpers',
  },
  {
    id: 'med-ace-04', name: 'Conveyor Drift', skyTheme: 'golden', par: 2,
    polygon: islandWideStraight(), tee: { x: 805, y: 270 }, cup: { x: 225, y: 270 },
    sandtraps: [], walls: [], rocks: [], boosters: [],
    belts: [{ x: 520, y: 270, width: 220, height: 66, angle: Math.PI, force: 720 }],
    slingshots: [], bumpers: [], spinners: [],
    tip: 'Let the belt carry you home',
  },
  {
    id: 'med-ace-05', name: 'Spinner Pass', skyTheme: 'day', par: 2,
    polygon: islandHexBowl(), tee: { x: 215, y: 280 }, cup: { x: 760, y: 280 },
    sandtraps: [{ x: 495, y: 175, rx: 58, ry: 20 }],
    walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 495, y: 335, length: 92, thickness: 12, angularSpeed: 2.0, initialAngle: 0 }],
    tip: 'Clear the spinning gate',
  },
  {
    id: 'med-ace-06', name: 'Slingshot Lane', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 220, y: 280 }, cup: { x: 785, y: 280 },
    sandtraps: [{ x: 520, y: 375, rx: 70, ry: 22 }],
    walls: [], rocks: [], boosters: [], belts: [],
    slingshots: [
      { x1: 370, y1: 175, x2: 590, y2: 175, kickSpeed: 560 },
    ],
    bumpers: [], spinners: [],
    tip: 'Keep it clean or snap off the sling',
  },
  {
    id: 'med-ace-07', name: 'Twin Sandbanks', skyTheme: 'golden', par: 2,
    polygon: islandWideStraight(), tee: { x: 800, y: 270 }, cup: { x: 225, y: 270 },
    sandtraps: [
      { x: 500, y: 200, rx: 75, ry: 28 },
      { x: 500, y: 340, rx: 75, ry: 28 },
    ],
    walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Pure line down the middle',
  },
  {
    id: 'med-ace-08', name: 'Diagonal Express', skyTheme: 'day', par: 2,
    polygon: islandArenaWide(), tee: { x: 820, y: 360 }, cup: { x: 215, y: 205 },
    sandtraps: [{ x: 640, y: 205, rx: 52, ry: 26 }],
    walls: [], rocks: [],
    boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 350, y: 345, radius: 22, bounceSpeed: 460 }],
    spinners: [],
    tip: 'Single 14 nails the diagonal',
  },
  {
    id: 'med-ace-09', name: 'Short Drop', skyTheme: 'golden', par: 2,
    polygon: islandTightCorridor(), tee: { x: 750, y: 280 }, cup: { x: 390, y: 280 },
    sandtraps: [{ x: 565, y: 225, rx: 55, ry: 18 }],
    walls: [], rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Watch speed — don’t skip the lip',
  },
  {
    id: 'med-ace-10', name: 'Sunlit Bridge', skyTheme: 'day', par: 2,
    polygon: islandTwinBridge(), tee: { x: 810, y: 280 }, cup: { x: 205, y: 280 },
    sandtraps: [], walls: [], rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 500, y: 240, radius: 14, bounceSpeed: 460 }],
    spinners: [],
    tip: 'Slip under the bridge bumper',
  },

  // --- MULTI-SHOT SET (10 holes with walls/hazards requiring setup shots) ---
  {
    id: 'med-multi-01', name: 'Bunker Bend', skyTheme: 'day', par: 3,
    polygon: islandDoglegUp(), tee: { x: 180, y: 375 }, cup: { x: 825, y: 245 },
    sandtraps: [{ x: 465, y: 380, rx: 52, ry: 28 }, { x: 750, y: 210, rx: 40, ry: 22 }],
    walls: [
      { x1: 425, y1: 315, x2: 590, y2: 315, thickness: 14, kind: 'rail' },
      { x1: 660, y1: 170, x2: 660, y2: 265, thickness: 14, kind: 'rock' },
      { x1: 725, y1: 255, x2: 725, y2: 340, thickness: 14, kind: 'rock' },
    ],
    rocks: [{ x: 300, y: 350, r: 16 }], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Dogleg right — play the corner',
  },
  {
    id: 'med-multi-02', name: 'Canyon Wall', skyTheme: 'golden', par: 3,
    polygon: islandArenaWide(), tee: { x: 185, y: 280 }, cup: { x: 815, y: 280 },
    sandtraps: [{ x: 500, y: 170, rx: 64, ry: 20 }, { x: 640, y: 382, rx: 64, ry: 26 }],
    walls: [{ x1: 500, y1: 215, x2: 500, y2: 350, thickness: 16, kind: 'rock' }],
    rocks: [{ x: 735, y: 360, r: 16 }], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 350, y: 210, radius: 22, bounceSpeed: 470 }],
    spinners: [],
    tip: 'Chip around the center divider',
  },
  {
    id: 'med-multi-03', name: 'Slingshot U-Turn', skyTheme: 'day', par: 3,
    polygon: islandDoglegDown(), tee: { x: 185, y: 215 }, cup: { x: 820, y: 335 },
    sandtraps: [{ x: 545, y: 268, rx: 56, ry: 26 }, { x: 758, y: 286, rx: 48, ry: 26 }, { x: 825, y: 378, rx: 48, ry: 22 }],
    walls: [
      { x1: 470, y1: 155, x2: 470, y2: 245, thickness: 14, kind: 'rail' },
      { x1: 695, y1: 240, x2: 695, y2: 325, thickness: 14, kind: 'rock' },
    ],
    rocks: [{ x: 775, y: 268, r: 16 }], boosters: [], belts: [],
    slingshots: [{ x1: 615, y1: 400, x2: 755, y2: 400, kickSpeed: 540 }],
    bumpers: [], spinners: [],
    tip: 'Watch the sling kicker below',
  },
  {
    id: 'med-multi-04', name: 'Windmill Gate', skyTheme: 'day', par: 3,
    polygon: islandHexBowl(), tee: { x: 185, y: 210 }, cup: { x: 815, y: 365 },
    sandtraps: [{ x: 320, y: 360, rx: 60, ry: 26 }],
    walls: [{ x1: 500, y1: 145, x2: 500, y2: 320, thickness: 14, kind: 'rail' }],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 500, y: 368, length: 92, thickness: 12, angularSpeed: 2.3, initialAngle: 0.4 }],
    tip: 'Lay up south of the windmill',
  },
  {
    id: 'med-multi-05', name: 'Triple Bumper Bay', skyTheme: 'golden', par: 3,
    polygon: islandArenaWide(), tee: { x: 175, y: 355 }, cup: { x: 825, y: 205 },
    sandtraps: [{ x: 500, y: 280, rx: 55, ry: 34 }],
    walls: [{ x1: 440, y1: 210, x2: 580, y2: 350, thickness: 16, kind: 'rock' }],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [
      { x: 340, y: 240, radius: 24, bounceSpeed: 490 },
      { x: 660, y: 320, radius: 24, bounceSpeed: 490 },
    ],
    spinners: [],
    tip: 'Two-shot route around the wall',
  },
  {
    id: 'med-multi-06', name: 'Reverse Belt Trap', skyTheme: 'day', par: 3,
    polygon: islandSCurve(), tee: { x: 180, y: 335 }, cup: { x: 825, y: 300 },
    sandtraps: [{ x: 460, y: 225, rx: 56, ry: 26 }, { x: 730, y: 350, rx: 44, ry: 22 }],
    walls: [{ x1: 355, y1: 152, x2: 355, y2: 235, thickness: 14, kind: 'rail' }],
    rocks: [], boosters: [],
    belts: [{ x: 640, y: 325, width: 150, height: 54, angle: Math.PI, force: 760 }],
    slingshots: [], bumpers: [], spinners: [],
    tip: 'Stay clear of the pushback belt',
  },
  {
    id: 'med-multi-07', name: 'Cliffside Guard', skyTheme: 'golden', par: 3,
    polygon: islandWideStraight(), tee: { x: 175, y: 270 }, cup: { x: 830, y: 270 },
    sandtraps: [{ x: 620, y: 270, rx: 46, ry: 55 }],
    walls: [
      { x1: 430, y1: 180, x2: 430, y2: 295, thickness: 14, kind: 'rail' },
      { x1: 685, y1: 245, x2: 685, y2: 360, thickness: 14, kind: 'rail' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Zig-zag past the staggered walls',
  },
  {
    id: 'med-multi-08', name: 'Crosswind Plaza', skyTheme: 'day', par: 3,
    polygon: islandArenaWide(), tee: { x: 825, y: 280 }, cup: { x: 175, y: 280 },
    sandtraps: [{ x: 320, y: 205, rx: 52, ry: 24 }],
    walls: [
      { x1: 500, y1: 212, x2: 500, y2: 352, thickness: 16, kind: 'rail' },
      { x1: 325, y1: 265, x2: 325, y2: 415, thickness: 14, kind: 'rock' },
      { x1: 245, y1: 210, x2: 245, y2: 275, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [],
    belts: [{ x: 650, y: 280, width: 150, height: 90, angle: -Math.PI / 2, force: 740 }],
    slingshots: [], bumpers: [], spinners: [],
    tip: 'Ride the side belt around the wall',
  },
  {
    id: 'med-multi-09', name: 'Pinball Corner', skyTheme: 'golden', par: 3,
    polygon: islandHexBowl(), tee: { x: 205, y: 360 }, cup: { x: 785, y: 205 },
    sandtraps: [{ x: 785, y: 270, rx: 42, ry: 22 }, { x: 345, y: 390, rx: 68, ry: 24 }],
    walls: [
      { x1: 280, y1: 260, x2: 745, y2: 260, thickness: 14, kind: 'rail' },
      { x1: 500, y1: 145, x2: 500, y2: 225, thickness: 14, kind: 'rock' },
      { x1: 685, y1: 145, x2: 685, y2: 225, thickness: 14, kind: 'rock' },
      { x1: 810, y1: 260, x2: 875, y2: 325, thickness: 14, kind: 'rock' },
    ],
    rocks: [{ x: 255, y: 300, r: 22 }], boosters: [], belts: [],
    slingshots: [{ x1: 140, y1: 185, x2: 260, y2: 145, kickSpeed: 580 }],
    bumpers: [{ x: 680, y: 330, radius: 24, bounceSpeed: 500 }],
    spinners: [],
    tip: 'Set up around the middle rail',
  },
  {
    id: 'med-multi-10', name: 'Twin Gate Island', skyTheme: 'day', par: 3,
    polygon: islandTwinBridge(), tee: { x: 185, y: 280 }, cup: { x: 825, y: 280 },
    sandtraps: [{ x: 710, y: 215, rx: 46, ry: 24 }],
    walls: [
      { x1: 350, y1: 180, x2: 350, y2: 300, thickness: 14, kind: 'rail' },
      { x1: 635, y1: 265, x2: 635, y2: 390, thickness: 14, kind: 'rail' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 500, y: 280, length: 82, thickness: 11, angularSpeed: 2.1, initialAngle: 0 }],
    tip: 'Smart 2-putt beats the twin gates',
  },
].map((c): PuttPuttCourse => ({
  ...c,
  skyTheme: c.skyTheme as 'day' | 'golden',
  walls: c.walls.map((w) => ({ ...w, kind: w.kind as WallObstacle['kind'] })),
  flowers: defaultFlowers(c.polygon),
}));

// ---------- 20 HARD COURSES (only 2 ace-able per round, 18 multi-shot!) ----------
export const HARD_COURSES: PuttPuttCourse[] = [
  // --- ACE-ABLE SET (only 2 chosen in ANY 5/10/15/20 hard round!) ---
  {
    id: 'hard-ace-01', name: 'Needle Eye', skyTheme: 'golden', par: 3,
    polygon: islandTightCorridor(), tee: { x: 825, y: 280 }, cup: { x: 190, y: 280 },
    sandtraps: [
      { x: 515, y: 220, rx: 75, ry: 18 },
      { x: 515, y: 340, rx: 75, ry: 18 },
    ],
    walls: [], rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 350, y: 235, radius: 18, bounceSpeed: 520 }],
    spinners: [],
    tip: 'Precision shot — speed must stay soft!',
  },
  {
    id: 'hard-ace-02', name: 'Sky Slingshot', skyTheme: 'day', par: 3,
    polygon: islandWideStraight(), tee: { x: 185, y: 270 }, cup: { x: 770, y: 270 },
    sandtraps: [{ x: 485, y: 340, rx: 68, ry: 22 }],
    walls: [], rocks: [],
    boosters: [{ x: 390, y: 270, width: 95, height: 42, angle: 0, accel: 820, minSpeed: 390 }],
    belts: [],
    slingshots: [{ x1: 620, y1: 180, x2: 760, y2: 180, kickSpeed: 600 }],
    bumpers: [], spinners: [],
    tip: 'Hit the exact speed off the booster',
  },

  // --- HARD MULTI-SHOT SET (18 tricky multi-hazard holes) ---
  {
    id: 'hard-multi-01', name: 'Fortress Wall', skyTheme: 'golden', par: 4,
    polygon: islandArenaWide(), tee: { x: 165, y: 280 }, cup: { x: 835, y: 280 },
    sandtraps: [{ x: 675, y: 280, rx: 48, ry: 60 }],
    walls: [
      { x1: 370, y1: 150, x2: 370, y2: 325, thickness: 16, kind: 'rock' },
      { x1: 545, y1: 235, x2: 545, y2: 415, thickness: 16, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 460, y: 200, radius: 22, bounceSpeed: 540 }],
    spinners: [],
    tip: 'Navigate the fortress maze',
  },
  {
    id: 'hard-multi-02', name: 'Bumper Gauntlet', skyTheme: 'day', par: 4,
    polygon: islandHexBowl(), tee: { x: 175, y: 280 }, cup: { x: 825, y: 280 },
    sandtraps: [{ x: 500, y: 175, rx: 64, ry: 22 }, { x: 500, y: 385, rx: 64, ry: 22 }],
    walls: [{ x1: 500, y1: 210, x2: 500, y2: 350, thickness: 16, kind: 'rail' }],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [
      { x: 320, y: 220, radius: 26, bounceSpeed: 560 },
      { x: 320, y: 340, radius: 26, bounceSpeed: 560 },
      { x: 675, y: 280, radius: 26, bounceSpeed: 560 },
    ],
    spinners: [],
    tip: 'Watch wild bumper rebounds',
  },
  {
    id: 'hard-multi-03', name: 'Razor Dogleg', skyTheme: 'golden', par: 4,
    polygon: islandDoglegUp(), tee: { x: 165, y: 380 }, cup: { x: 835, y: 225 },
    sandtraps: [{ x: 425, y: 385, rx: 52, ry: 24 }, { x: 690, y: 310, rx: 46, ry: 22 }],
    walls: [
      { x1: 355, y1: 392, x2: 355, y2: 422, thickness: 12, kind: 'rail' },
      { x1: 605, y1: 165, x2: 605, y2: 290, thickness: 14, kind: 'rail' },
      { x1: 725, y1: 245, x2: 725, y2: 340, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 515, y: 295, length: 92, thickness: 12, angularSpeed: 2.5, initialAngle: 0.3 }],
    tip: 'Time your layup past the spinner',
  },
  {
    id: 'hard-multi-04', name: 'Headwind Strip', skyTheme: 'day', par: 4,
    polygon: islandArenaWide(), tee: { x: 175, y: 340 }, cup: { x: 830, y: 205 },
    sandtraps: [{ x: 610, y: 365, rx: 75, ry: 26 }],
    walls: [
      { x1: 425, y1: 145, x2: 425, y2: 325, thickness: 16, kind: 'rock' },
      { x1: 705, y1: 205, x2: 705, y2: 320, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [],
    belts: [
      { x: 560, y: 245, width: 170, height: 64, angle: Math.PI, force: 860 },
    ],
    slingshots: [{ x1: 215, y1: 150, x2: 350, y2: 150, kickSpeed: 580 }],
    bumpers: [], spinners: [],
    tip: 'Fight the pushback conveyor',
  },
  {
    id: 'hard-multi-05', name: 'Twin Windmills', skyTheme: 'golden', par: 4,
    polygon: islandArenaWide(), tee: { x: 175, y: 225 }, cup: { x: 835, y: 355 },
    sandtraps: [{ x: 500, y: 280, rx: 42, ry: 42 }],
    walls: [
      { x1: 500, y1: 145, x2: 500, y2: 270, thickness: 14, kind: 'rail' },
      { x1: 500, y1: 335, x2: 500, y2: 418, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [
      { x: 335, y: 300, length: 100, thickness: 12, angularSpeed: 2.4, initialAngle: 0 },
      { x: 675, y: 260, length: 100, thickness: 12, angularSpeed: -2.6, initialAngle: 1.1 },
    ],
    tip: 'Two opposing spinners guard the cup',
  },
  {
    id: 'hard-multi-06', name: 'Sling Canyon', skyTheme: 'day', par: 4,
    polygon: islandSCurve(), tee: { x: 165, y: 345 }, cup: { x: 835, y: 300 },
    sandtraps: [{ x: 430, y: 255, rx: 42, ry: 22 }, { x: 660, y: 355, rx: 68, ry: 28 }],
    walls: [{ x1: 365, y1: 155, x2: 365, y2: 238, thickness: 14, kind: 'rock' }],
    rocks: [{ x: 770, y: 365, r: 16 }], boosters: [], belts: [],
    slingshots: [
      { x1: 515, y1: 160, x2: 635, y2: 245, kickSpeed: 620 },
      { x1: 585, y1: 400, x2: 730, y2: 390, kickSpeed: 620 },
    ],
    bumpers: [{ x: 725, y: 260, radius: 20, bounceSpeed: 540 }],
    spinners: [],
    tip: 'Control every slingshot rebound',
  },
  {
    id: 'hard-multi-07', name: 'Sand Sea', skyTheme: 'golden', par: 4,
    polygon: islandWideStraight(), tee: { x: 175, y: 270 }, cup: { x: 830, y: 270 },
    sandtraps: [
      { x: 385, y: 270, rx: 68, ry: 68 },
      { x: 615, y: 270, rx: 68, ry: 68 },
    ],
    walls: [
      { x1: 500, y1: 180, x2: 500, y2: 300, thickness: 16, kind: 'rock' },
      { x1: 705, y1: 255, x2: 705, y2: 362, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Keep off the deep bunkers',
  },
  {
    id: 'hard-multi-08', name: 'Bumper Crossroad', skyTheme: 'day', par: 4,
    polygon: islandHexBowl(), tee: { x: 825, y: 280 }, cup: { x: 175, y: 280 },
    sandtraps: [{ x: 615, y: 185, rx: 48, ry: 22 }],
    walls: [{ x1: 465, y1: 195, x2: 465, y2: 365, thickness: 16, kind: 'rail' }],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [
      { x: 605, y: 310, radius: 24, bounceSpeed: 540 },
      { x: 335, y: 220, radius: 22, bounceSpeed: 540 },
      { x: 335, y: 340, radius: 22, bounceSpeed: 540 },
    ],
    spinners: [],
    tip: 'Bank safely past the center post',
  },
  {
    id: 'hard-multi-09', name: 'Spiral Reef', skyTheme: 'day', par: 4,
    polygon: islandArenaWide(), tee: { x: 250, y: 230 }, cup: { x: 820, y: 355 },
    sandtraps: [{ x: 460, y: 375, rx: 72, ry: 24 }],
    walls: [
      { x1: 200, y1: 295, x2: 410, y2: 295, thickness: 14, kind: 'rail' },
      { x1: 410, y1: 155, x2: 410, y2: 295, thickness: 14, kind: 'rail' },
      { x1: 600, y1: 245, x2: 600, y2: 415, thickness: 14, kind: 'rail' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Chip north, then drop down east',
  },
  {
    id: 'hard-multi-10', name: 'Overdrive Alley', skyTheme: 'golden', par: 4,
    polygon: islandTwinBridge(), tee: { x: 825, y: 280 }, cup: { x: 175, y: 280 },
    sandtraps: [{ x: 265, y: 215, rx: 45, ry: 24 }],
    walls: [
      { x1: 645, y1: 170, x2: 645, y2: 295, thickness: 14, kind: 'rail' },
      { x1: 355, y1: 265, x2: 355, y2: 385, thickness: 14, kind: 'rail' },
    ],
    rocks: [],
    boosters: [{ x: 500, y: 280, width: 70, height: 42, angle: -Math.PI / 2, accel: 900, minSpeed: 420 }],
    belts: [], slingshots: [], bumpers: [], spinners: [],
    tip: 'Side-booster kicks balls north',
  },
  {
    id: 'hard-multi-11', name: 'Iron Gate', skyTheme: 'day', par: 4,
    polygon: islandDoglegDown(), tee: { x: 170, y: 215 }, cup: { x: 830, y: 335 },
    sandtraps: [{ x: 560, y: 355, rx: 58, ry: 24 }],
    walls: [
      { x1: 410, y1: 160, x2: 410, y2: 222, thickness: 14, kind: 'rock' },
      { x1: 640, y1: 240, x2: 640, y2: 325, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 525, y: 295, length: 90, thickness: 12, angularSpeed: 2.5, initialAngle: 0.7 }],
    tip: 'Two solid gates protect the green',
  },
  {
    id: 'hard-multi-12', name: 'Drift Matrix', skyTheme: 'golden', par: 4,
    polygon: islandArenaWide(), tee: { x: 170, y: 365 }, cup: { x: 830, y: 205 },
    sandtraps: [],
    walls: [{ x1: 500, y1: 225, x2: 500, y2: 415, thickness: 16, kind: 'rail' }],
    rocks: [{ x: 320, y: 225, r: 22 }],
    boosters: [],
    belts: [
      { x: 660, y: 280, width: 180, height: 90, angle: Math.PI / 2, force: 780 },
    ],
    slingshots: [{ x1: 780, y1: 410, x2: 905, y2: 355, kickSpeed: 600 }],
    bumpers: [], spinners: [],
    tip: 'Beat the vertical down-belt',
  },
  {
    id: 'hard-multi-13', name: 'Cliff Labyrinth', skyTheme: 'day', par: 4,
    polygon: islandEmeraldPeaks(), tee: { x: 825, y: 270 }, cup: { x: 175, y: 270 },
    sandtraps: [{ x: 595, y: 245, rx: 40, ry: 22 }],
    walls: [
      { x1: 530, y1: 175, x2: 530, y2: 252, thickness: 14, kind: 'rock' },
      { x1: 360, y1: 256, x2: 360, y2: 332, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 695, y: 280, radius: 20, bounceSpeed: 520 }],
    spinners: [],
    tip: 'Thread south then north around rocks',
  },
  {
    id: 'hard-multi-14', name: 'Pinwheel Bay', skyTheme: 'golden', par: 4,
    polygon: islandHexBowl(), tee: { x: 200, y: 365 }, cup: { x: 795, y: 205 },
    sandtraps: [{ x: 355, y: 200, rx: 52, ry: 22 }],
    walls: [{ x1: 500, y1: 265, x2: 500, y2: 415, thickness: 14, kind: 'rail' }],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 635, y: 215, radius: 22, bounceSpeed: 560 }],
    spinners: [{ x: 500, y: 200, length: 94, thickness: 12, angularSpeed: 2.7, initialAngle: 0.2 }],
    tip: 'Squeeze through the top pinwheel',
  },
  {
    id: 'hard-multi-15', name: 'Double Sling', skyTheme: 'day', par: 4,
    polygon: islandDiagonalUp(), tee: { x: 175, y: 360 }, cup: { x: 830, y: 205 },
    sandtraps: [{ x: 535, y: 330, rx: 56, ry: 24 }],
    walls: [
      { x1: 485, y1: 195, x2: 485, y2: 335, thickness: 14, kind: 'rock' },
      { x1: 695, y1: 160, x2: 695, y2: 255, thickness: 14, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [],
    slingshots: [
      { x1: 315, y1: 245, x2: 425, y2: 205, kickSpeed: 620 },
      { x1: 645, y1: 155, x2: 755, y2: 145, kickSpeed: 620 },
    ],
    bumpers: [], spinners: [],
    tip: 'Soft putts tame the double slings',
  },
  {
    id: 'hard-multi-16', name: 'Hazard Chute', skyTheme: 'golden', par: 4,
    polygon: islandArenaWide(), tee: { x: 825, y: 210 }, cup: { x: 175, y: 355 },
    sandtraps: [{ x: 500, y: 205, rx: 60, ry: 24 }, { x: 500, y: 355, rx: 60, ry: 24 }],
    walls: [
      { x1: 625, y1: 150, x2: 625, y2: 295, thickness: 16, kind: 'rock' },
      { x1: 375, y1: 265, x2: 375, y2: 415, thickness: 16, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [], slingshots: [],
    bumpers: [{ x: 500, y: 280, radius: 22, bounceSpeed: 540 }],
    spinners: [],
    tip: 'Center bumper guards the chute',
  },
  {
    id: 'hard-multi-17', name: 'Crown Lock', skyTheme: 'day', par: 4,
    polygon: islandTwinBridge(), tee: { x: 175, y: 280 }, cup: { x: 825, y: 280 },
    sandtraps: [{ x: 705, y: 335, rx: 52, ry: 24 }],
    walls: [],
    rocks: [{ x: 315, y: 235, r: 22 }, { x: 315, y: 325, r: 22 }, { x: 500, y: 280, r: 12 }],
    boosters: [], belts: [], slingshots: [], bumpers: [],
    spinners: [{ x: 645, y: 280, length: 90, thickness: 12, angularSpeed: 2.5, initialAngle: 1.0 }],
    tip: 'Tight rocks & bridge spinner',
  },
  {
    id: 'hard-multi-18', name: 'Sky Citadel', skyTheme: 'golden', par: 4,
    polygon: islandHexBowl(), tee: { x: 190, y: 215 }, cup: { x: 810, y: 350 },
    sandtraps: [{ x: 325, y: 350, rx: 60, ry: 26 }],
    walls: [
      { x1: 420, y1: 145, x2: 420, y2: 315, thickness: 16, kind: 'rock' },
      { x1: 595, y1: 245, x2: 595, y2: 415, thickness: 16, kind: 'rock' },
    ],
    rocks: [], boosters: [], belts: [],
    slingshots: [{ x1: 715, y1: 145, x2: 830, y2: 195, kickSpeed: 620 }],
    bumpers: [{ x: 508, y: 205, radius: 18, bounceSpeed: 540 }],
    spinners: [{ x: 508, y: 345, length: 82, thickness: 11, angularSpeed: -2.4, initialAngle: 0.4 }],
    tip: 'Grand finale — earn every stroke!',
  },
].map((c): PuttPuttCourse => ({
  ...c,
  skyTheme: c.skyTheme as 'day' | 'golden',
  walls: c.walls.map((w) => ({ ...w, kind: w.kind as WallObstacle['kind'] })),
  flowers: defaultFlowers(c.polygon),
}));

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Picks `holeCount` holes respecting the exact difficulty ace-ability rule:
 * - EASY: wide obstacle-free fairways
 * - MEDIUM: about half the holes (round(N/2)) are finishable in 1 throw
 * - HARD: EXACTLY 2 holes are finishable in 1 throw
 */
export function buildRoundCourses(
  holeCount: PuttPuttHoleCount,
  difficulty: PuttPuttDifficulty
): PuttPuttCourse[] {
  if (difficulty === 'EASY') {
    return shuffleArray(EASY_COURSES).slice(0, holeCount);
  }
  if (difficulty === 'MEDIUM') {
    const acePool = MEDIUM_COURSES.slice(0, 10);
    const multiPool = MEDIUM_COURSES.slice(10, 20);
    const aceNeeded = Math.round(holeCount / 2);
    const multiNeeded = holeCount - aceNeeded;
    return shuffleArray([
      ...shuffleArray(acePool).slice(0, aceNeeded),
      ...shuffleArray(multiPool).slice(0, multiNeeded),
    ]);
  }
  // HARD: strictly 2 ace-able holes per round regardless of round length
  const acePool = HARD_COURSES.slice(0, 2);
  const multiPool = HARD_COURSES.slice(2);
  const multiNeeded = holeCount - 2;
  return shuffleArray([...acePool, ...shuffleArray(multiPool).slice(0, multiNeeded)]);
}

// ---------- GAME STATE MACHINE ----------

export interface PuttPuttPlayerInput {
  id: string;
  username: string;
  avatar_url?: string;
}

export interface PuttPuttPlayerState {
  id: string;
  username: string;
  avatar_url?: string;
  color: string;
  ballX: number;
  ballY: number;
  strokesOnHole: number;
  dartsThrownThisTurn: number;
  holeScores: (number | null)[];
  totalStrokes: number;
  holesInOne: number;
  finishedHole: boolean;
}

export type PuttPuttPhase = 'PLAY' | 'ROUND_COMPLETE';

export interface PuttPuttState {
  phase: PuttPuttPhase;
  difficulty: PuttPuttDifficulty;
  holeCount: PuttPuttHoleCount;
  courses: PuttPuttCourse[];
  holeIndex: number;
  players: PuttPuttPlayerState[];
  activePlayerIndex: number;
  needsTakeout: boolean;
  lastCallout: string | null;
}

export function createPuttPuttState(
  squad: PuttPuttPlayerInput[],
  holeCount: PuttPuttHoleCount,
  difficulty: PuttPuttDifficulty,
  courses?: PuttPuttCourse[]
): PuttPuttState {
  const chosenCourses = courses && courses.length === holeCount ? courses : buildRoundCourses(holeCount, difficulty);
  const firstTee = chosenCourses[0].tee;
  return {
    phase: 'PLAY',
    difficulty,
    holeCount,
    courses: chosenCourses,
    holeIndex: 0,
    activePlayerIndex: 0,
    needsTakeout: false,
    lastCallout: null,
    players: squad.map((p, idx) => ({
      id: p.id,
      username: p.username,
      avatar_url: p.avatar_url,
      color: PLAYER_BALL_COLORS[idx % PLAYER_BALL_COLORS.length],
      ballX: firstTee.x,
      ballY: firstTee.y,
      strokesOnHole: 0,
      dartsThrownThisTurn: 0,
      holeScores: Array(holeCount).fill(null),
      totalStrokes: 0,
      holesInOne: 0,
      finishedHole: false,
    })),
  };
}

export function clonePuttPuttState(state: PuttPuttState): PuttPuttState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, holeScores: [...p.holeScores] })),
  };
}

export function getNextUnfinishedPlayerIndex(state: PuttPuttState, fromIndex: number): number {
  const n = state.players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromIndex + offset) % n;
    if (!state.players[idx].finishedHole) return idx;
  }
  return -1;
}

/**
 * Applies the settled result of a single dart throw to the game state.
 */
export function resolvePuttPuttShot(
  prev: PuttPuttState,
  endX: number,
  endY: number,
  inCup: boolean,
  skippedCup: boolean
): { next: PuttPuttState; holeAdvanced: boolean; outcomeLabel: string } {
  const next = clonePuttPuttState(prev);
  const player = next.players[next.activePlayerIndex];
  const course = next.courses[next.holeIndex];

  player.ballX = endX;
  player.ballY = endY;
  player.strokesOnHole += 1;
  player.dartsThrownThisTurn += 1;
  player.totalStrokes += 1;

  let outcomeLabel = '';
  let holeDoneForPlayer = false;

  if (inCup) {
    holeDoneForPlayer = true;
    player.finishedHole = true;
    player.holeScores[next.holeIndex] = player.strokesOnHole;
    if (player.strokesOnHole === 1) {
      player.holesInOne += 1;
      outcomeLabel = 'HOLE IN ONE!';
    } else {
      const diff = player.strokesOnHole - course.par;
      if (diff <= -2) outcomeLabel = 'EAGLE!';
      else if (diff === -1) outcomeLabel = 'BIRDIE!';
      else if (diff === 0) outcomeLabel = 'PAR!';
      else if (diff === 1) outcomeLabel = 'BOGEY';
      else outcomeLabel = `SUNK IN ${player.strokesOnHole}`;
    }
  } else if (player.strokesOnHole >= PUTT_PUTT_MAX_STROKES) {
    holeDoneForPlayer = true;
    player.finishedHole = true;
    player.holeScores[next.holeIndex] = PUTT_PUTT_MAX_STROKES;
    outcomeLabel = `MAX CAP (${PUTT_PUTT_MAX_STROKES})`;
  } else if (skippedCup) {
    outcomeLabel = 'TOO FAST! SKIPPED!';
  }

  let holeAdvanced = false;
  const allFinishedHole = next.players.every((p) => p.finishedHole);

  if (allFinishedHole) {
    if (next.holeIndex + 1 >= next.holeCount) {
      next.phase = 'ROUND_COMPLETE';
      next.needsTakeout = false;
    } else {
      next.holeIndex += 1;
      holeAdvanced = true;
      const nextTee = next.courses[next.holeIndex].tee;
      next.players.forEach((p) => {
        p.ballX = nextTee.x;
        p.ballY = nextTee.y;
        p.strokesOnHole = 0;
        p.dartsThrownThisTurn = 0;
        p.finishedHole = false;
      });
      next.activePlayerIndex = next.players.length > 1 ? 0 : 0;
      next.needsTakeout = next.players.length > 1 || player.dartsThrownThisTurn >= PUTT_PUTT_DARTS_PER_TURN;
    }
  } else if (holeDoneForPlayer || player.dartsThrownThisTurn >= PUTT_PUTT_DARTS_PER_TURN) {
    const nextIdx = getNextUnfinishedPlayerIndex(next, next.activePlayerIndex);
    if (nextIdx !== -1 && nextIdx !== next.activePlayerIndex) {
      player.dartsThrownThisTurn = 0;
      next.activePlayerIndex = nextIdx;
      next.players[nextIdx].dartsThrownThisTurn = 0;
      next.needsTakeout = true;
    } else {
      // Solo player (or last unfinished player): reset dart counter with gentle takeout reminder
      player.dartsThrownThisTurn = 0;
      next.needsTakeout = true;
    }
  }

  next.lastCallout = outcomeLabel || null;
  return { next, holeAdvanced, outcomeLabel };
}

export function getPuttPuttStandings(players: PuttPuttPlayerState[]): PuttPuttPlayerState[] {
  return [...players].sort((a, b) => {
    if (a.totalStrokes !== b.totalStrokes) return a.totalStrokes - b.totalStrokes;
    if (b.holesInOne !== a.holesInOne) return b.holesInOne - a.holesInOne;
    return a.username.localeCompare(b.username);
  });
}

export function formatScoreToPar(totalStrokes: number, totalPar: number): string {
  const diff = totalStrokes - totalPar;
  if (diff === 0) return 'E';
  return diff > 0 ? `+${diff}` : `${diff}`;
}
