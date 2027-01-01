'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BALL_RADIUS,
  BOARD_R_INNER_MAX,
  BOARD_R_OBULL,
  BOARD_R_OUTER_MAX,
  BOARD_R_OUTER_MIN,
  BOARD_R_TRIPLE_MID,
  COURSE_HEIGHT,
  COURSE_WIDTH,
  DARTBOARD_ORDER,
  PUTT_PUTT_DIFFICULTIES,
  createInitialBallSim,
  getShotVectorForBall,
  stepBallSimulation,
  type BallSimulationState,
  type PuttPuttCourse,
  type PuttPuttDifficulty,
  type PuttPuttPlayerState,
  type ShotRing,
} from '@/lib/engines/puttPutt';
import { PuttPuttAudio } from '@/lib/services/puttPuttAudio';

export interface ActiveShotRequest {
  id: number;
  segment: string;
  ringOverride?: ShotRing;
  coords?: { x: number; y: number } | null;
}

export interface ShotResolvedPayload {
  endX: number;
  endY: number;
  inCup: boolean;
  skippedCup: boolean;
  hitBumper: boolean;
  hitSand: boolean;
  hitSlingshot: boolean;
  hitSpinner: boolean;
  hitBooster: boolean;
  hitBelt: boolean;
  powerLabel: string;
  powerPct: number;
  rawSegment: string;
}

interface PuttPuttStageProps {
  course: PuttPuttCourse;
  difficulty: PuttPuttDifficulty;
  players: PuttPuttPlayerState[];
  activePlayerIndex: number;
  pendingShot: ActiveShotRequest | null;
  effectsOn: boolean;
  radarInteractive: boolean;
  onManualDart: (segment: string, ringOverride?: ShotRing, coords?: { x: number; y: number } | null) => void;
  onShotComplete: (result: ShotResolvedPayload) => void;
  onRollingChange?: (rolling: boolean) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

interface HoveredWedge {
  segment: string;
  ring: ShotRing;
  label: string;
  angle: number;
  /** Real Autodarts-style normalized coords (+Y up) for exact intra-wedge angle & continuous power */
  coords?: { x: number; y: number };
  powerPct: number;
  estDistance: number;
}

interface LastImpactPin {
  originX: number;
  originY: number;
  nx: number;
  ny: number;
  ring: ShotRing;
  life: number;
  maxLife: number;
}

interface PowerReadout {
  segment: string;
  label: string;
  ring: ShotRing;
  powerPct: number;
  estDistance: number;
}

// Visual radar radius in course units centered on the active ball
const RADAR_R = {
  dbull: 17,
  obull: 32,
  inner: 72,
  triple: 92,
  outer: 126,
  double: 150,
  numbers: 170,
};

function getRingFromRadius(dist: number): ShotRing | null {
  if (dist <= RADAR_R.dbull) return 'DBULL';
  if (dist <= RADAR_R.obull) return 'OBULL';
  if (dist <= RADAR_R.inner) return 'INNER';
  if (dist <= RADAR_R.triple) return 'TRIPLE';
  if (dist <= RADAR_R.outer) return 'OUTER';
  if (dist <= RADAR_R.double + 10) return 'DOUBLE';
  return null;
}

function getPowerZoneColor(ring: ShotRing): string {
  switch (ring) {
    case 'DBULL':
    case 'OBULL':
      return '#4ADE80';
    case 'INNER':
      return '#38BDF8';
    case 'OUTER':
      return '#22D3EE';
    case 'TRIPLE':
      return '#FACC15';
    case 'DOUBLE':
      return '#FB7185';
    default:
      return '#94A3B8';
  }
}

function ringBoardCoordsToCanvasRadius(rNorm: number): number {
  if (rNorm <= 0.0374) return (rNorm / 0.0374) * RADAR_R.dbull;
  if (rNorm <= BOARD_R_OBULL) return RADAR_R.dbull + ((rNorm - 0.0374) / (BOARD_R_OBULL - 0.0374)) * (RADAR_R.obull - RADAR_R.dbull);
  if (rNorm <= BOARD_R_INNER_MAX) return RADAR_R.obull + ((rNorm - BOARD_R_OBULL) / (BOARD_R_INNER_MAX - BOARD_R_OBULL)) * (RADAR_R.inner - RADAR_R.obull);
  if (rNorm <= 0.6294) return RADAR_R.inner + ((rNorm - BOARD_R_INNER_MAX) / (0.6294 - BOARD_R_INNER_MAX)) * (RADAR_R.triple - RADAR_R.inner);
  if (rNorm <= BOARD_R_OUTER_MAX) return RADAR_R.triple + ((rNorm - 0.6294) / (BOARD_R_OUTER_MAX - 0.6294)) * (RADAR_R.outer - RADAR_R.triple);
  return RADAR_R.outer + Math.min(1, (rNorm - BOARD_R_OUTER_MAX) / (1.0 - BOARD_R_OUTER_MAX)) * (RADAR_R.double - RADAR_R.outer);
}

function segmentFromPointer(
  dx: number,
  dy: number,
  ball: { x: number; y: number },
  cup: { x: number; y: number },
  difficulty: PuttPuttDifficulty
): HoveredWedge | null {
  const dist = Math.hypot(dx, dy);
  const ring = getRingFromRadius(dist);
  if (!ring) return null;

  if (ring === 'DBULL') {
    const shot = getShotVectorForBall('BULL', ball, cup, 'DBULL', null, difficulty);
    return { segment: 'BULL', ring, label: shot.powerLabel, angle: shot.angle, powerPct: shot.powerPct, estDistance: shot.estDistance };
  }
  if (ring === 'OBULL') {
    const shot = getShotVectorForBall('25', ball, cup, 'OBULL', null, difficulty);
    return { segment: '25', ring, label: shot.powerLabel, angle: shot.angle, powerPct: shot.powerPct, estDistance: shot.estDistance };
  }

  const pointerAngle = Math.atan2(dy, dx);
  let deg = (pointerAngle * 180) / Math.PI;
  // Convert so 0° = top (20 wedge center), clockwise
  deg = (deg + 90 + 9 + 360) % 360;
  const idx = Math.floor(deg / 18) % 20;
  const num = DARTBOARD_ORDER[idx];
  const prefix = ring === 'TRIPLE' ? 'T' : ring === 'DOUBLE' ? 'D' : 'S';

  // Map radar ring radius directly into WDF normalized dartboard radius so hover/click matches physical darts
  let normR = BOARD_R_TRIPLE_MID;
  if (ring === 'INNER') {
    const t = Math.max(0, Math.min(1, (dist - RADAR_R.obull) / (RADAR_R.inner - RADAR_R.obull)));
    normR = BOARD_R_OBULL + t * (BOARD_R_INNER_MAX - BOARD_R_OBULL);
  } else if (ring === 'OUTER') {
    const t = Math.max(0, Math.min(1, (dist - RADAR_R.triple) / (RADAR_R.outer - RADAR_R.triple)));
    normR = BOARD_R_OUTER_MIN + t * (BOARD_R_OUTER_MAX - BOARD_R_OUTER_MIN);
  } else if (ring === 'DOUBLE') {
    normR = 0.965;
  }
  // Convert canvas direction (+Y down) into Autodarts Pi coords (+Y up)
  const coords = { x: Math.cos(pointerAngle) * normR, y: -Math.sin(pointerAngle) * normR };
  const segment = `${prefix}${num}`;
  const shot = getShotVectorForBall(segment, ball, cup, ring, coords, difficulty);

  return {
    segment,
    ring: shot.ring,
    label: shot.powerLabel,
    angle: shot.angle,
    coords,
    powerPct: shot.powerPct,
    estDistance: shot.estDistance,
  };
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[]) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

export function PuttPuttStage({
  course,
  difficulty,
  players,
  activePlayerIndex,
  pendingShot,
  effectsOn,
  radarInteractive,
  onManualDart,
  onShotComplete,
  onRollingChange,
}: PuttPuttStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<BallSimulationState | null>(null);
  const shotMetaRef = useRef<{ segment: string; label: string; powerPct: number; startedAt: number } | null>(null);
  const lastShotIdRef = useRef<number>(0);
  const particlesRef = useRef<Particle[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const bumperPulseRef = useRef<Record<number, number>>({});
  const slingPulseRef = useRef<Record<number, number>>({});
  const boosterPulseRef = useRef<Record<number, number>>({});
  const shakeRef = useRef(0);
  const hoveredRef = useRef<HoveredWedge | null>(null);
  const lastPinRef = useRef<LastImpactPin | null>(null);
  const clockRef = useRef(0);
  const readoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hoveredTip, setHoveredTip] = useState<HoveredWedge | null>(null);
  const [lastShotReadout, setLastShotReadout] = useState<PowerReadout | null>(null);

  // Refs for latest props inside rAF
  const propsRef = useRef({
    course,
    difficulty,
    players,
    activePlayerIndex,
    effectsOn,
    onShotComplete,
    onRollingChange,
  });
  useEffect(() => {
    propsRef.current = {
      course,
      difficulty,
      players,
      activePlayerIndex,
      effectsOn,
      onShotComplete,
      onRollingChange,
    };
  }, [course, difficulty, players, activePlayerIndex, effectsOn, onShotComplete, onRollingChange]);

  // Clear visual effects cleanly when switching holes
  useEffect(() => {
    simRef.current = null;
    trailRef.current = [];
    particlesRef.current = [];
    ripplesRef.current = [];
    bumperPulseRef.current = {};
    slingPulseRef.current = {};
    boosterPulseRef.current = {};
    lastPinRef.current = null;
    shakeRef.current = 0;
    propsRef.current.onRollingChange?.(false);
  }, [course.id]);

  useEffect(() => {
    return () => {
      if (readoutTimerRef.current) clearTimeout(readoutTimerRef.current);
    };
  }, []);

  // Trigger a new shot simulation whenever pendingShot increments
  useEffect(() => {
    if (!pendingShot || pendingShot.id === lastShotIdRef.current) return;
    lastShotIdRef.current = pendingShot.id;

    const { course: c, difficulty: diff, players: ps, activePlayerIndex: ai, effectsOn: sfx, onShotComplete: done, onRollingChange: rollingCb } =
      propsRef.current;
    const activePlayer = ps[ai];
    if (!activePlayer) return;

    const shot = getShotVectorForBall(
      pendingShot.segment,
      { x: activePlayer.ballX, y: activePlayer.ballY },
      c.cup,
      pendingShot.ringOverride,
      pendingShot.coords,
      diff
    );

    if (shot.isMiss) {
      if (sfx) PuttPuttAudio.playSand();
      done({
        endX: activePlayer.ballX,
        endY: activePlayer.ballY,
        inCup: false,
        skippedCup: false,
        hitBumper: false,
        hitSand: false,
        hitSlingshot: false,
        hitSpinner: false,
        hitBooster: false,
        hitBelt: false,
        powerLabel: 'Whiff',
        powerPct: 0,
        rawSegment: 'MISS',
      });
      return;
    }

    if (sfx) PuttPuttAudio.playStroke(Math.min(1, shot.speed / 790));
    trailRef.current = [{ x: activePlayer.ballX, y: activePlayer.ballY }];
    shotMetaRef.current = { segment: shot.raw, label: shot.powerLabel, powerPct: shot.powerPct, startedAt: clockRef.current };

    if (shot.boardCoords) {
      lastPinRef.current = {
        originX: activePlayer.ballX,
        originY: activePlayer.ballY,
        nx: shot.boardCoords.nx,
        ny: shot.boardCoords.ny,
        ring: shot.ring,
        life: 0,
        maxLife: 1.8,
      };
    }

    if (readoutTimerRef.current) clearTimeout(readoutTimerRef.current);
    setLastShotReadout({
      segment: shot.raw,
      label: shot.powerLabel,
      ring: shot.ring,
      powerPct: shot.powerPct,
      estDistance: shot.estDistance,
    });
    readoutTimerRef.current = setTimeout(() => setLastShotReadout(null), 2600);

    simRef.current = createInitialBallSim(
      activePlayer.ballX,
      activePlayer.ballY,
      Math.cos(shot.angle) * shot.speed,
      Math.sin(shot.angle) * shot.speed
    );
    ripplesRef.current.push({
      x: activePlayer.ballX,
      y: activePlayer.ballY,
      r: 8,
      maxR: 34,
      life: 0,
      maxLife: 0.35,
      color: getPowerZoneColor(shot.ring),
    });
    rollingCb?.(true);
  }, [pendingShot]);

  // Spawn helper
  const spawnBurst = (x: number, y: number, color: string, count: number, speed = 130) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 15,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.4,
        size: 2.5 + Math.random() * 4,
        color,
      });
    }
  };

  // Convert client pointer to course space (matching centered canvas transform)
  const pointerToCourse = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / (COURSE_WIDTH + 80), rect.height / (COURSE_HEIGHT + 130));
    const drawW = COURSE_WIDTH * scale;
    const drawH = COURSE_HEIGHT * scale;
    const offsetX = (rect.width - drawW) * 0.5;
    const offsetY = (rect.height - drawH) * 0.44;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!radarInteractive || simRef.current) {
      if (hoveredRef.current) {
        hoveredRef.current = null;
        setHoveredTip(null);
      }
      return;
    }
    const pt = pointerToCourse(e.clientX, e.clientY);
    const active = propsRef.current.players[propsRef.current.activePlayerIndex];
    if (!pt || !active) return;
    const wedge = segmentFromPointer(
      pt.x - active.ballX,
      pt.y - active.ballY,
      { x: active.ballX, y: active.ballY },
      propsRef.current.course.cup,
      propsRef.current.difficulty
    );
    hoveredRef.current = wedge;
    setHoveredTip(wedge);
  };

  const handlePointerLeave = () => {
    hoveredRef.current = null;
    setHoveredTip(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!radarInteractive || simRef.current) return;
    const pt = pointerToCourse(e.clientX, e.clientY);
    const active = propsRef.current.players[propsRef.current.activePlayerIndex];
    if (!pt || !active) return;
    const wedge = segmentFromPointer(
      pt.x - active.ballX,
      pt.y - active.ballY,
      { x: active.ballX, y: active.ballY },
      propsRef.current.course.cup,
      propsRef.current.difficulty
    );
    if (!wedge) return;
    onManualDart(wedge.segment, wedge.ring, wedge.coords || null);
  };

  // Main 60fps Canvas Render & Physics Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      clockRef.current += dt;
      const t = clockRef.current;

      const {
        course: c,
        difficulty: diff,
        players: ps,
        activePlayerIndex: ai,
        effectsOn: sfx,
        onShotComplete: done,
        onRollingChange: rollingCb,
      } = propsRef.current;
      const cfg = PUTT_PUTT_DIFFICULTIES[diff];
      const activePlayer = ps[ai];

      // Step active ball simulation
      const sim = simRef.current;
      if (sim) {
        const res = stepBallSimulation(sim, c, diff, dt);
        trailRef.current.push({ x: sim.x, y: sim.y });
        if (trailRef.current.length > 26) trailRef.current.shift();

        for (const ev of res.events) {
          if (ev.type === 'wall') {
            if (sfx && ev.speed > 90) PuttPuttAudio.playWall();
            spawnBurst(ev.x, ev.y, '#ECFCCB', 3, 60);
          } else if (ev.type === 'bumper') {
            if (ev.id !== undefined) bumperPulseRef.current[ev.id] = 1;
            shakeRef.current = Math.max(shakeRef.current, 6);
            if (sfx) PuttPuttAudio.playBumper();
            spawnBurst(ev.x, ev.y, '#FDE047', 10, 170);
            ripplesRef.current.push({ x: ev.x, y: ev.y, r: 18, maxR: 58, life: 0, maxLife: 0.35, color: '#FACC15' });
          } else if (ev.type === 'slingshot') {
            if (ev.id !== undefined) slingPulseRef.current[ev.id] = 1;
            shakeRef.current = Math.max(shakeRef.current, 4.5);
            if (sfx) PuttPuttAudio.playSlingshot();
            spawnBurst(ev.x, ev.y, '#FB7185', 8, 150);
          } else if (ev.type === 'spinner') {
            shakeRef.current = Math.max(shakeRef.current, 3);
            if (sfx) PuttPuttAudio.playSpinner();
            spawnBurst(ev.x, ev.y, '#FFFFFF', 5, 110);
          } else if (ev.type === 'booster') {
            if (ev.id !== undefined) boosterPulseRef.current[ev.id] = 1;
            if (sfx) PuttPuttAudio.playBooster();
            spawnBurst(ev.x, ev.y, '#22D3EE', 7, 130);
          } else if (ev.type === 'belt') {
            if (sfx) PuttPuttAudio.playBelt();
            spawnBurst(ev.x, ev.y, '#38BDF8', 6, 105);
          } else if (ev.type === 'sand') {
            if (sfx) PuttPuttAudio.playSand();
            spawnBurst(ev.x, ev.y, '#FDE68A', 8, 85);
          } else if (ev.type === 'lip_skip') {
            if (sfx) PuttPuttAudio.playLipSkip();
            ripplesRef.current.push({ x: ev.x, y: ev.y, r: 12, maxR: 50, life: 0, maxLife: 0.4, color: '#FCA5A5' });
            spawnBurst(ev.x, ev.y, '#FFFFFF', 6, 120);
          } else if (ev.type === 'cup') {
            const isAce = (activePlayer?.strokesOnHole ?? 0) === 0;
            if (sfx) PuttPuttAudio.playCupSink(isAce);
            ripplesRef.current.push({ x: ev.x, y: ev.y, r: 10, maxR: 72, life: 0, maxLife: 0.55, color: '#FACC15' });
            spawnBurst(ev.x, ev.y, isAce ? '#FACC15' : '#4ADE80', isAce ? 26 : 16, isAce ? 230 : 160);
            if (isAce) spawnBurst(ev.x, ev.y, '#FFFFFF', 14, 190);
          }
        }

        if (res.settled) {
          const meta = shotMetaRef.current || { segment: 'S20', label: 'Putt', powerPct: 54 };
          simRef.current = null;
          shotMetaRef.current = null;
          rollingCb?.(false);
          done({
            endX: sim.x,
            endY: sim.y,
            inCup: sim.inCup,
            skippedCup: sim.skippedCup,
            hitBumper: sim.hitBumper,
            hitSand: sim.hitSand,
            hitSlingshot: sim.hitSlingshot,
            hitSpinner: sim.hitSpinner,
            hitBooster: sim.hitBooster,
            hitBelt: sim.hitBelt,
            powerLabel: meta.label,
            powerPct: meta.powerPct,
            rawSegment: meta.segment,
          });
        }
      }

      // Decay pulses & shake
      shakeRef.current = Math.max(0, shakeRef.current - dt * 26);
      for (const k of Object.keys(bumperPulseRef.current)) {
        const idx = Number(k);
        bumperPulseRef.current[idx] = Math.max(0, bumperPulseRef.current[idx] - dt * 4.5);
      }
      for (const k of Object.keys(slingPulseRef.current)) {
        const idx = Number(k);
        slingPulseRef.current[idx] = Math.max(0, slingPulseRef.current[idx] - dt * 5);
      }
      for (const k of Object.keys(boosterPulseRef.current)) {
        const idx = Number(k);
        boosterPulseRef.current[idx] = Math.max(0, boosterPulseRef.current[idx] - dt * 4);
      }

      // Update particles & ripples
      particlesRef.current = particlesRef.current.filter((p) => {
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 120 * dt;
        p.vx *= 0.96;
        return p.life < p.maxLife;
      });
      ripplesRef.current = ripplesRef.current.filter((r) => {
        r.life += dt;
        r.r = r.maxR * (r.life / r.maxLife);
        return r.life < r.maxLife;
      });
      if (lastPinRef.current) {
        lastPinRef.current.life += dt;
        if (lastPinRef.current.life >= lastPinRef.current.maxLife) {
          lastPinRef.current = null;
        }
      }

      // Draw to high-DPI canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.floor(rect.width * dpr));
        const h = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, rect.width, rect.height);

          const scale = Math.min(rect.width / (COURSE_WIDTH + 80), rect.height / (COURSE_HEIGHT + 130));
          const drawW = COURSE_WIDTH * scale;
          const drawH = COURSE_HEIGHT * scale;
          const offsetX = (rect.width - drawW) * 0.5;
          const offsetY = (rect.height - drawH) * 0.44;
          const shakeX = shakeRef.current > 0 ? (Math.random() - 0.5) * shakeRef.current * 1.6 : 0;
          const shakeY = shakeRef.current > 0 ? (Math.random() - 0.5) * shakeRef.current * 1.6 : 0;
          const bobY = Math.sin(t * 1.15) * 3.5; // Gentle floating island levitation!

          ctx.translate(offsetX + shakeX, offsetY + shakeY + bobY);
          ctx.scale(scale, scale);

          // 1. Soft atmospheric drop shadow underneath floating island
          ctx.save();
          ctx.fillStyle = 'rgba(10, 56, 110, 0.22)';
          ctx.beginPath();
          ctx.ellipse(500, 495, 360, 32, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // 2. Extruded 2.5D floating cliff underside & spires
          drawFloatingCliff(ctx, c.polygon, t);

          // 3. Thick raised grass lip bevel
          ctx.save();
          ctx.translate(0, 12);
          tracePolygon(ctx, c.polygon);
          ctx.fillStyle = '#3B8A1F';
          ctx.fill();
          ctx.lineWidth = 22;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#35791D';
          ctx.stroke();
          ctx.restore();

          // 4. Outer turf rail border
          ctx.save();
          tracePolygon(ctx, c.polygon);
          ctx.lineWidth = 20;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#8FE34E';
          ctx.stroke();
          ctx.lineWidth = 5;
          ctx.strokeStyle = '#4B9B26';
          ctx.stroke();
          ctx.restore();

          // 5. Clipped interior fairway with diagonal mowed grass stripes
          ctx.save();
          tracePolygon(ctx, c.polygon);
          ctx.clip();

          const turfGrad = ctx.createLinearGradient(0, 120, 0, 440);
          turfGrad.addColorStop(0, '#72D13E');
          turfGrad.addColorStop(1, '#50B329');
          ctx.fillStyle = turfGrad;
          ctx.fillRect(0, 0, COURSE_WIDTH, COURSE_HEIGHT);

          // Diagonal mowed lawn stripes
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          for (let x = -200; x < COURSE_WIDTH + 300; x += 56) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + 28, 0);
            ctx.lineTo(x - 120, COURSE_HEIGHT);
            ctx.lineTo(x - 148, COURSE_HEIGHT);
            ctx.closePath();
            ctx.fill();
          }

          // Subtle inner rail ambient shadow
          tracePolygon(ctx, c.polygon);
          ctx.lineWidth = 14;
          ctx.strokeStyle = 'rgba(20, 83, 45, 0.22)';
          ctx.stroke();

          // 6. Sandtraps (recessed golden bunkers)
          for (const st of c.sandtraps) {
            ctx.save();
            ctx.translate(st.x, st.y);
            ctx.rotate(st.rotation || 0);
            ctx.beginPath();
            ctx.ellipse(0, 0, st.rx, st.ry, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#C69749';
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(0, 3, st.rx - 4, st.ry - 3, 0, 0, Math.PI * 2);
            const sGrad = ctx.createLinearGradient(0, -st.ry, 0, st.ry);
            sGrad.addColorStop(0, '#F5DEB3');
            sGrad.addColorStop(1, '#E6C275');
            ctx.fillStyle = sGrad;
            ctx.fill();
            // Subtle sand dots
            ctx.fillStyle = 'rgba(161, 114, 48, 0.35)';
            for (let di = -2; di <= 2; di++) {
              ctx.beginPath();
              ctx.arc(di * (st.rx * 0.28), (di % 2) * 5, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          // 7. Conveyor belts
          for (const belt of c.belts) {
            drawConveyorBelt(ctx, belt, t);
          }

          // 8. Booster pads
          for (let bi = 0; bi < c.boosters.length; bi++) {
            drawBoosterPad(ctx, c.boosters[bi], t, boosterPulseRef.current[bi] || 0);
          }

          // 9. Soft decorative ripple target ring near the cup
          const pulseR = cfg.cupRadius + 16 + Math.sin(t * 2.5) * 6;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(c.cup.x, c.cup.y, pulseR, 0, Math.PI * 2);
          ctx.stroke();

          // 10. Tee mat circle
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.beginPath();
          ctx.arc(c.tee.x, c.tee.y, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.lineWidth = 2;
          ctx.stroke();

          // 11. Cup hole
          ctx.save();
          ctx.beginPath();
          ctx.arc(c.cup.x, c.cup.y, cfg.cupRadius + 3, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.fill();
          const holeGrad = ctx.createRadialGradient(
            c.cup.x, c.cup.y + 4, 2,
            c.cup.x, c.cup.y, cfg.cupRadius
          );
          holeGrad.addColorStop(0, '#04120B');
          holeGrad.addColorStop(0.75, '#0F291A');
          holeGrad.addColorStop(1, '#1E462E');
          ctx.beginPath();
          ctx.arc(c.cup.x, c.cup.y, cfg.cupRadius, 0, Math.PI * 2);
          ctx.fillStyle = holeGrad;
          ctx.fill();
          ctx.restore();

          // 12. Interior walls
          for (const w of c.walls) {
            drawInteriorWall(ctx, w);
          }

          // 13. Slingshots
          for (let si = 0; si < c.slingshots.length; si++) {
            drawSlingshot(ctx, c.slingshots[si], slingPulseRef.current[si] || 0);
          }

          // 14. Decorative rocks (solid obstacles)
          for (const rk of c.rocks) {
            drawRockObstacle(ctx, rk.x, rk.y, rk.r);
          }

          // 15. Pinball bumpers
          for (let bi = 0; bi < c.bumpers.length; bi++) {
            drawBumper(ctx, c.bumpers[bi], bumperPulseRef.current[bi] || 0);
          }

          // 16. Rotating spinners
          const spinnerTime = sim ? sim.elapsed : t;
          for (const sp of c.spinners) {
            drawSpinner(ctx, sp, spinnerTime);
          }

          // 17. Active shot rolling trail
          if (trailRef.current.length > 1) {
            for (let i = 1; i < trailRef.current.length; i++) {
              const p0 = trailRef.current[i - 1];
              const p1 = trailRef.current[i];
              const alpha = (i / trailRef.current.length) * 0.55;
              ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
              ctx.lineWidth = (i / trailRef.current.length) * 9;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.stroke();
            }
          }

          ctx.restore(); // end fairway clip

          // 18. Tiny rim wildflowers along island edge
          if (c.flowers) {
            for (let fi = 0; fi < c.flowers.length; fi++) {
              const fl = c.flowers[fi];
              ctx.fillStyle = fi % 2 === 0 ? '#FEF08A' : '#FFFFFF';
              ctx.beginPath();
              ctx.arc(fl.x - 5, fl.y, 3.5, 0, Math.PI * 2);
              ctx.arc(fl.x + 4, fl.y + 2, 3, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#F59E0B';
              ctx.beginPath();
              ctx.arc(fl.x - 5, fl.y, 1.4, 0, Math.PI * 2);
              ctx.arc(fl.x + 4, fl.y + 2, 1.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // 19. Waving flag rising above the cup
          drawFlag(ctx, c.cup.x, c.cup.y, t);

          // 20. Ripples & particles
          for (const r of ripplesRef.current) {
            const alpha = Math.max(0, 1 - r.life / r.maxLife);
            ctx.strokeStyle = r.color;
            ctx.globalAlpha = alpha * 0.85;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          for (const p of particlesRef.current) {
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // 21. Inactive player balls (ghosted marker rings)
          ps.forEach((pl, idx) => {
            if (idx === ai || pl.finishedHole) return;
            drawBall(ctx, pl.ballX, pl.ballY, pl.color, false, t);
          });

          // 22. Active player ball (or live rolling sim position)
          if (activePlayer) {
            const bx = sim ? sim.x : activePlayer.ballX;
            const by = sim ? sim.y : activePlayer.ballY;
            // On-ball translucent dartboard radar overlay (hidden while ball rolls)
            if (!sim && !activePlayer.finishedHole) {
              drawDartRadar(ctx, bx, by, hoveredRef.current, t);
              if (hoveredRef.current) {
                drawAimPreview(ctx, bx, by, hoveredRef.current);
              }
            }
            if (lastPinRef.current) {
              drawLastImpactPin(ctx, lastPinRef.current);
            }
            drawBall(ctx, bx, by, activePlayer.color, true, t);
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const activeReadout: PowerReadout | null =
    hoveredTip && radarInteractive
      ? {
          segment: hoveredTip.segment,
          label: hoveredTip.label,
          ring: hoveredTip.ring,
          powerPct: hoveredTip.powerPct,
          estDistance: hoveredTip.estDistance,
        }
      : lastShotReadout;
  const barColor = activeReadout ? getPowerZoneColor(activeReadout.ring) : '#38BDF8';

  return (
    <div className="relative h-full w-full select-none">
      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        className={`h-full w-full touch-none ${hoveredTip ? 'cursor-crosshair' : 'cursor-default'}`}
        aria-label={`Putt Putt course: ${course.name}`}
      />
      {activeReadout && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 min-w-[270px] rounded-2xl border border-white/30 bg-[#0F2938]/92 px-4 py-2 shadow-xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-3 leading-none">
            <div className="flex items-baseline gap-2">
              <span className="font-arcade text-xl font-black tracking-wide text-amber-300">
                {activeReadout.segment}
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-white/90">
                {activeReadout.label}
              </span>
            </div>
            <span className="font-arcade text-lg font-black tabular-nums text-white">
              {activeReadout.powerPct}%
            </span>
          </div>
          <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{ width: `${Math.min(100, Math.max(4, activeReadout.powerPct))}%`, backgroundColor: barColor }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/65 tabular-nums">
            <span>Soft</span>
            <span>Roll ~{Math.round(activeReadout.estDistance)}</span>
            <span>Max</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- 2.5D DRAWING HELPERS ----------

function drawFloatingCliff(ctx: CanvasRenderingContext2D, poly: { x: number; y: number }[], t: number) {
  // Draw tapered rocky cliff cones under bottom-facing edges
  const depthSamples: { x: number; y: number; drop: number }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    if (p.y >= 260) {
      const seed = Math.sin(p.x * 0.043 + p.y * 0.071);
      depthSamples.push({ x: p.x, y: p.y + 10, drop: 78 + Math.abs(seed) * 75 });
    }
  }
  depthSamples.sort((a, b) => a.x - b.x);

  // Broad rock slab behind spires
  if (depthSamples.length >= 2) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(depthSamples[0].x - 10, depthSamples[0].y - 30);
    for (let i = 0; i < depthSamples.length; i++) {
      const s = depthSamples[i];
      ctx.lineTo(s.x, s.y + s.drop * 0.72);
      if (i < depthSamples.length - 1) {
        const mid = depthSamples[i + 1];
        ctx.lineTo((s.x + mid.x) * 0.5, Math.max(s.y, mid.y) + ((s.drop + mid.drop) * 0.55));
      }
    }
    ctx.lineTo(depthSamples[depthSamples.length - 1].x + 10, depthSamples[depthSamples.length - 1].y - 30);
    ctx.closePath();
    const rockGrad = ctx.createLinearGradient(0, 290, 0, 510);
    rockGrad.addColorStop(0, '#B8784A');
    rockGrad.addColorStop(0.55, '#8A522F');
    rockGrad.addColorStop(1, '#58321A');
    ctx.fillStyle = rockGrad;
    ctx.fill();
    ctx.restore();
  }

  // Faceted rock spires for crisp 2.5D depth
  for (let i = 0; i < depthSamples.length; i++) {
    const s = depthSamples[i];
    const halfW = 36 + (i % 3) * 14;
    // Shadow facet
    ctx.fillStyle = '#6F4023';
    ctx.beginPath();
    ctx.moveTo(s.x - halfW, s.y - 4);
    ctx.lineTo(s.x + halfW, s.y - 4);
    ctx.lineTo(s.x + 2, s.y + s.drop);
    ctx.closePath();
    ctx.fill();
    // Sunlit left facet
    ctx.fillStyle = '#C78854';
    ctx.beginPath();
    ctx.moveTo(s.x - halfW, s.y - 4);
    ctx.lineTo(s.x, s.y - 4);
    ctx.lineTo(s.x + 2, s.y + s.drop);
    ctx.closePath();
    ctx.fill();
    // Mid ridge line
    ctx.fillStyle = '#9D6237';
    ctx.beginPath();
    ctx.moveTo(s.x - halfW * 0.35, s.y - 4);
    ctx.lineTo(s.x + halfW * 0.4, s.y - 4);
    ctx.lineTo(s.x + 2, s.y + s.drop * 0.85);
    ctx.closePath();
    ctx.fill();
    // Hanging emerald vines swaying gently
    const sway = Math.sin(t * 1.8 + i) * 3;
    ctx.strokeStyle = '#1E7E2F';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x - 16, s.y + 4);
    ctx.quadraticCurveTo(s.x - 18 + sway, s.y + 26, s.x - 12 + sway * 1.4, s.y + 44);
    ctx.stroke();
    ctx.strokeStyle = '#4ADE80';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(s.x + 12, s.y + 4);
    ctx.quadraticCurveTo(s.x + 10 + sway, s.y + 20, s.x + 15 + sway, s.y + 34);
    ctx.stroke();
  }
}

function drawInteriorWall(
  ctx: CanvasRenderingContext2D,
  w: { x1: number; y1: number; x2: number; y2: number; thickness?: number; kind?: 'rail' | 'rock' }
) {
  const th = w.thickness || 14;
  ctx.save();
  ctx.lineCap = 'round';
  // Drop shadow
  ctx.strokeStyle = 'rgba(15, 45, 20, 0.35)';
  ctx.lineWidth = th + 4;
  ctx.beginPath();
  ctx.moveTo(w.x1, w.y1 + 6);
  ctx.lineTo(w.x2, w.y2 + 6);
  ctx.stroke();

  if (w.kind === 'rock') {
    ctx.strokeStyle = '#5B3720';
    ctx.lineWidth = th + 2;
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();
    ctx.strokeStyle = '#B8845A';
    ctx.lineWidth = th - 4;
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1 - 2);
    ctx.lineTo(w.x2, w.y2 - 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#C26D1F';
    ctx.lineWidth = th + 2;
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();
    ctx.strokeStyle = '#F5B041';
    ctx.lineWidth = th - 4;
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1 - 2);
    ctx.lineTo(w.x2, w.y2 - 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRockObstacle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(15, 45, 20, 0.32)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 6, r * 1.05, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
  g.addColorStop(0, '#D1A074');
  g.addColorStop(0.7, '#8C5B38');
  g.addColorStop(1, '#583720');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#432815';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawConveyorBelt(
  ctx: CanvasRenderingContext2D,
  belt: { x: number; y: number; width: number; height: number; angle: number },
  t: number
) {
  ctx.save();
  ctx.translate(belt.x, belt.y);
  ctx.rotate(belt.angle);
  const hw = belt.width * 0.5;
  const hh = belt.height * 0.5;

  // Frame housing
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.roundRect(-hw - 4, -hh - 4, belt.width + 8, belt.height + 8, 10);
  ctx.fill();
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, belt.width, belt.height, 7);
  ctx.fill();

  // Animated moving chevrons
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, belt.width, belt.height, 7);
  ctx.clip();
  const spacing = 28;
  const scroll = (t * 135) % spacing;
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let x = -hw - spacing + scroll; x < hw + spacing; x += spacing) {
    ctx.beginPath();
    ctx.moveTo(x - 8, -hh + 10);
    ctx.lineTo(x + 7, 0);
    ctx.lineTo(x - 8, hh - 10);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, belt.width, belt.height, 7);
  ctx.stroke();
  ctx.restore();
}

function drawBoosterPad(
  ctx: CanvasRenderingContext2D,
  b: { x: number; y: number; width: number; height: number; angle: number },
  t: number,
  pulse: number
) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  const hw = b.width * 0.5;
  const hh = b.height * 0.5;

  ctx.fillStyle = pulse > 0.1 ? '#67E8F9' : '#0891B2';
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, b.width, b.height, 10);
  ctx.fill();
  ctx.strokeStyle = '#CFFAFE';
  ctx.lineWidth = 3;
  ctx.stroke();

  const phase = (t * 5) % 3;
  for (let i = 0; i < 3; i++) {
    const cx = -hw + (b.width * (i + 0.5)) / 3;
    const bright = Math.abs(phase - i) < 0.7;
    ctx.strokeStyle = bright ? '#FEF08A' : 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 8, -hh + 10);
    ctx.lineTo(cx + 8, 0);
    ctx.lineTo(cx - 8, hh - 10);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSlingshot(
  ctx: CanvasRenderingContext2D,
  sl: { x1: number; y1: number; x2: number; y2: number },
  pulse: number
) {
  const dx = sl.x2 - sl.x1;
  const dy = sl.y2 - sl.y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (sl.x1 + sl.x2) * 0.5 + nx * pulse * 10;
  const my = (sl.y1 + sl.y2) * 0.5 + ny * pulse * 10;

  ctx.save();
  // Elastic band
  ctx.strokeStyle = pulse > 0.1 ? '#FEF08A' : '#FB7185';
  ctx.lineWidth = 8 + pulse * 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sl.x1, sl.y1);
  ctx.quadraticCurveTo(mx, my, sl.x2, sl.y2);
  ctx.stroke();

  ctx.strokeStyle = '#FFF1F2';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sl.x1, sl.y1);
  ctx.quadraticCurveTo(mx, my, sl.x2, sl.y2);
  ctx.stroke();

  // Chrome anchor posts
  for (const [px, py] of [
    [sl.x1, sl.y1],
    [sl.x2, sl.y2],
  ]) {
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBumper(
  ctx: CanvasRenderingContext2D,
  bmp: { x: number; y: number; radius: number },
  pulse: number
) {
  const r = bmp.radius * (1 + pulse * 0.24);
  ctx.save();
  // Shadow
  ctx.fillStyle = 'rgba(15, 45, 20, 0.36)';
  ctx.beginPath();
  ctx.arc(bmp.x, bmp.y + 5, r + 1, 0, Math.PI * 2);
  ctx.fill();
  // Outer bumper ring
  ctx.fillStyle = pulse > 0.1 ? '#FEF08A' : '#EF4444';
  ctx.beginPath();
  ctx.arc(bmp.x, bmp.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#7F1D1D';
  ctx.stroke();
  // Inner gold ring
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(bmp.x, bmp.y, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  // Glossy white dome
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(bmp.x, bmp.y, r * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(bmp.x - r * 0.22, bmp.y - r * 0.22, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSpinner(
  ctx: CanvasRenderingContext2D,
  sp: { x: number; y: number; length: number; thickness: number; angularSpeed: number; initialAngle: number },
  elapsed: number
) {
  const angle = sp.initialAngle + sp.angularSpeed * elapsed;
  ctx.save();
  ctx.translate(sp.x, sp.y);
  ctx.rotate(angle);

  // Shadow
  ctx.fillStyle = 'rgba(15, 45, 20, 0.28)';
  ctx.beginPath();
  ctx.roundRect(-sp.length * 0.5, -sp.thickness * 0.5 + 5, sp.length, sp.thickness, 6);
  ctx.fill();

  // Blade body
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-sp.length * 0.5, -sp.thickness * 0.5, sp.length, sp.thickness, 6);
  ctx.fill();
  ctx.stroke();

  // Red end stripes
  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.roundRect(-sp.length * 0.5 + 2, -sp.thickness * 0.5 + 2, sp.length * 0.24, sp.thickness - 4, 4);
  ctx.roundRect(sp.length * 0.26 - 2, -sp.thickness * 0.5 + 2, sp.length * 0.24, sp.thickness - 4, 4);
  ctx.fill();

  // Center brass hub
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(0, 0, sp.thickness * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#78350F';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  const wave = Math.sin(t * 4.5) * 4;
  ctx.save();
  // Pole shadow
  ctx.strokeStyle = 'rgba(15, 45, 20, 0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 28, y + 6);
  ctx.stroke();
  // Pole
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 68);
  ctx.stroke();
  // Fluttering crimson pennant
  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = '#991B1B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 2, y - 66);
  ctx.quadraticCurveTo(x + 20, y - 62 + wave, x + 40, y - 54 - wave * 0.6);
  ctx.quadraticCurveTo(x + 20, y - 47 + wave * 0.5, x + 2, y - 42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Pole gold knob
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(x, y - 70, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  isActive: boolean,
  t: number
) {
  const r = isActive ? BALL_RADIUS : BALL_RADIUS * 0.82;
  ctx.save();
  if (!isActive) ctx.globalAlpha = 0.68;

  // Ground contact shadow
  ctx.fillStyle = 'rgba(15, 35, 18, 0.42)';
  ctx.beginPath();
  ctx.ellipse(x + 1.5, y + 4.5, r * 0.95, r * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isActive) {
    // Gentle pulsing halo ring
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, r + 4 + Math.sin(t * 5) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Spherical gradient
  const grad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 1, x, y, r);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.32, color);
  grad.addColorStop(1, '#0F172A');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = isActive ? 2 : 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawDartRadar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hovered: HoveredWedge | null,
  t: number
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer translucent backing glow
  const backGrad = ctx.createRadialGradient(0, 0, RADAR_R.dbull, 0, 0, RADAR_R.double + 6);
  backGrad.addColorStop(0, 'rgba(255,255,255,0.28)');
  backGrad.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  backGrad.addColorStop(1, 'rgba(255,255,255,0.06)');
  ctx.fillStyle = backGrad;
  ctx.beginPath();
  ctx.arc(0, 0, RADAR_R.double, 0, Math.PI * 2);
  ctx.fill();

  // Alternating faint wedges for easy alignment
  for (let i = 0; i < 20; i++) {
    const startA = ((-90 + i * 18 - 9) * Math.PI) / 180;
    const endA = ((-90 + i * 18 + 9) * Math.PI) / 180;
    const isEven = i % 2 === 0;
    const num = DARTBOARD_ORDER[i];

    ctx.beginPath();
    ctx.moveTo(Math.cos(startA) * RADAR_R.obull, Math.sin(startA) * RADAR_R.obull);
    ctx.arc(0, 0, RADAR_R.double, startA, endA);
    ctx.arc(0, 0, RADAR_R.obull, endA, startA, true);
    ctx.closePath();
    ctx.fillStyle = isEven ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 41, 56, 0.10)';
    ctx.fill();

    // Highlight hovered wedge + exact power ring
    if (hovered && hovered.segment.endsWith(String(num)) && hovered.ring !== 'DBULL' && hovered.ring !== 'OBULL') {
      const rIn =
        hovered.ring === 'INNER'
          ? RADAR_R.obull
          : hovered.ring === 'TRIPLE'
            ? RADAR_R.inner
            : hovered.ring === 'OUTER'
              ? RADAR_R.triple
              : RADAR_R.outer;
      const rOut =
        hovered.ring === 'INNER'
          ? RADAR_R.inner
          : hovered.ring === 'TRIPLE'
            ? RADAR_R.triple
            : hovered.ring === 'OUTER'
              ? RADAR_R.outer
              : RADAR_R.double;
      ctx.beginPath();
      ctx.arc(0, 0, rOut, startA, endA);
      ctx.arc(0, 0, rIn, endA, startA, true);
      ctx.closePath();
      ctx.fillStyle =
        hovered.ring === 'DOUBLE'
          ? 'rgba(239, 68, 68, 0.58)'
          : hovered.ring === 'TRIPLE'
            ? 'rgba(250, 204, 21, 0.58)'
            : 'rgba(56, 189, 248, 0.48)';
      ctx.fill();
    }
  }

  // Concentric ring lines (Bull, Single, Triple, Double)
  const rings = [
    { r: RADAR_R.obull, lw: 1.5, alpha: 0.65 },
    { r: RADAR_R.inner, lw: 1.5, alpha: 0.55 },
    { r: RADAR_R.triple, lw: 2.2, alpha: 0.72 },
    { r: RADAR_R.outer, lw: 1.5, alpha: 0.55 },
    { r: RADAR_R.double, lw: 3, alpha: 0.85 },
  ];
  for (const ring of rings) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${ring.alpha})`;
    ctx.lineWidth = ring.lw;
    ctx.beginPath();
    ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Subtle radial sector lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 20; i++) {
    const a = ((-90 + i * 18 - 9) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * RADAR_R.obull, Math.sin(a) * RADAR_R.obull);
    ctx.lineTo(Math.cos(a) * RADAR_R.double, Math.sin(a) * RADAR_R.double);
    ctx.stroke();
  }

  // Bullseye hover ring
  if (hovered && (hovered.ring === 'DBULL' || hovered.ring === 'OBULL')) {
    ctx.fillStyle = hovered.ring === 'DBULL' ? 'rgba(239, 68, 68, 0.6)' : 'rgba(34, 197, 94, 0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, hovered.ring === 'DBULL' ? RADAR_R.dbull : RADAR_R.obull, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer radar subtle pulse ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, RADAR_R.double + 6 + Math.sin(t * 2.5) * 2.5, 0, Math.PI * 2);
  ctx.stroke();

  // High-contrast clockwise dartboard numbers around the ball
  ctx.font = '900 18px "Barlow Condensed", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 20; i++) {
    const a = ((-90 + i * 18) * Math.PI) / 180;
    const tx = Math.cos(a) * RADAR_R.numbers;
    const ty = Math.sin(a) * RADAR_R.numbers;
    const label = String(DARTBOARD_ORDER[i]);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(15, 41, 56, 0.88)';
    ctx.strokeText(label, tx, ty);
    ctx.fillStyle = hovered?.segment.endsWith(label) ? '#FDE047' : '#FFFFFF';
    ctx.fillText(label, tx, ty);
  }

  ctx.restore();
}

function drawAimPreview(ctx: CanvasRenderingContext2D, bx: number, by: number, hovered: HoveredWedge) {
  const color = getPowerZoneColor(hovered.ring);
  const previewLen = Math.min(hovered.estDistance, 740);
  const endX = bx + Math.cos(hovered.angle) * previewLen;
  const endY = by + Math.sin(hovered.angle) * previewLen;
  const capped = hovered.estDistance > 740;

  ctx.save();
  // Crisp dashed aim trajectory line along the exact shot angle
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.setLineDash([10, 9]);
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  if (!capped) {
    // Bold predicted stopping-distance dot on flat turf
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(endX, endY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Arrowhead indicating shot carries past preview range
    const ax = endX - Math.cos(hovered.angle) * 14;
    const ay = endY - Math.sin(hovered.angle) * 14;
    const nx = -Math.sin(hovered.angle) * 8;
    const ny = Math.cos(hovered.angle) * 8;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(ax + nx, ay + ny);
    ctx.lineTo(ax - nx, ay - ny);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawLastImpactPin(ctx: CanvasRenderingContext2D, pin: LastImpactPin) {
  const progress = Math.min(1, pin.life / pin.maxLife);
  const alpha = Math.max(0, 1 - progress * progress);
  const normR = Math.hypot(pin.nx, pin.ny);
  const canvasR = ringBoardCoordsToCanvasRadius(normR);
  const angle = Math.atan2(pin.ny, pin.nx);
  const px = pin.originX + Math.cos(angle) * canvasR;
  const py = pin.originY + Math.sin(angle) * canvasR;
  const color = getPowerZoneColor(pin.ring);

  ctx.save();
  ctx.globalAlpha = alpha;
  // Direction ray from ball center to impact dart pin
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(pin.originX, pin.originY);
  ctx.lineTo(px, py);
  ctx.stroke();

  // Pulsing outer ring
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(px, py, 7 + progress * 10, 0, Math.PI * 2);
  ctx.stroke();

  // Solid impact dot
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px, py, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
