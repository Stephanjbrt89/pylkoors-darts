'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Crown,
  Flag,
  Home,
  LayoutGrid,
  Music,
  RotateCcw,
  SkipForward,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SquadSelect } from '@/components/SquadSelect';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { NewRecordModal, type BrokenRecordEntry } from '@/components/NewRecordModal';
import { PuttPuttLogo } from '@/components/PuttPuttLogo';
import {
  PuttPuttStage,
  type ActiveShotRequest,
  type ShotResolvedPayload,
} from '@/components/PuttPuttStage';
import {
  PUTT_PUTT_DARTS_PER_TURN,
  PUTT_PUTT_DIFFICULTIES,
  PUTT_PUTT_HOLE_COUNTS,
  PUTT_PUTT_MAX_STROKES,
  createPuttPuttState,
  formatScoreToPar,
  getPuttPuttStandings,
  resolvePuttPuttShot,
  type PuttPuttDifficulty,
  type PuttPuttHoleCount,
  type PuttPuttPlayerInput,
  type PuttPuttState,
  type ShotRing,
} from '@/lib/engines/puttPutt';
import { PuttPuttAudio } from '@/lib/services/puttPuttAudio';
import { SoundService } from '@/lib/services/soundService';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import type { PlayerProfile } from '@/lib/services/profileService';
import type { Dart } from '@/types/schema';

function segmentToDart(segment: string): Dart {
  const clean = (segment || '').trim().toUpperCase();
  if (!clean || clean === 'MISS' || clean === 'M' || clean === '0') {
    return { score: 0, multiplier: 0, raw: 'MISS' };
  }
  if (clean === 'BULL' || clean === 'DBULL' || clean === 'D25' || clean === '50') {
    return { score: 25, multiplier: 2, raw: 'BULL' };
  }
  if (clean === '25' || clean === 'OBULL' || clean === 'S25' || clean === 'SBULL') {
    return { score: 25, multiplier: 1, raw: '25' };
  }
  const match = clean.match(/^([SDT])(\d{1,2})$/);
  if (match) {
    const prefix = match[1];
    const num = Number(match[2]);
    const multiplier = prefix === 'T' ? 3 : prefix === 'D' ? 2 : 1;
    return { score: num, multiplier, raw: `${prefix}${num}` };
  }
  const numOnly = Number(clean);
  if (Number.isFinite(numOnly) && numOnly >= 1 && numOnly <= 20) {
    return { score: numOnly, multiplier: 1, raw: `S${numOnly}` };
  }
  return { score: 0, multiplier: 0, raw: clean };
}

type ScreenStep = 'SQUAD' | 'SETUP' | 'PLAY';

export default function PuttPuttPage() {
  const router = useRouter();
  const [screen, setScreen] = useState<ScreenStep>('SQUAD');
  const [selectedSquad, setSelectedSquad] = useState<PuttPuttPlayerInput[]>([]);
  const [holeCount, setHoleCount] = useState<PuttPuttHoleCount>(5);
  const [difficulty, setDifficulty] = useState<PuttPuttDifficulty>('EASY');

  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<PuttPuttState | null>(null);
  const [history, setHistory] = useState<PuttPuttState[]>([]);

  const [pendingShot, setPendingShot] = useState<ActiveShotRequest | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [visitDarts, setVisitDarts] = useState<Dart[]>([]);
  const [historyDarts, setHistoryDarts] = useState<Dart[][]>([]);

  const [musicOn, setMusicOn] = useState(false);
  const [effectsOn, setEffectsOn] = useState(true);
  const [showScorecard, setShowScorecard] = useState(false);
  const [callout, setCallout] = useState<{ text: string; tone: 'gold' | 'green' | 'red' | 'sky' } | null>(null);
  const [recordData, setRecordData] = useState<{
    type: string;
    value: number;
    name: string;
    extraRecords: BrokenRecordEntry[];
  } | null>(null);

  const shotCounterRef = useRef(0);
  const shotQueueRef = useRef<Array<{ segment: string; ringOverride?: ShotRing }>>([]);
  const visitDartsRef = useRef<Dart[]>([]);
  const gameStateRef = useRef<PuttPuttState | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const effectsOnRef = useRef(effectsOn);
  const isRollingRef = useRef(false);
  const finalizedMatchRef = useRef<string | null>(null);
  const calloutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    effectsOnRef.current = effectsOn;
  }, [effectsOn]);

  useEffect(() => {
    isRollingRef.current = isRolling;
  }, [isRolling]);

  const syncVisitDarts = useCallback((next: Dart[]) => {
    visitDartsRef.current = next;
    setVisitDarts(next);
  }, []);

  const syncGameState = useCallback((next: PuttPuttState | null) => {
    gameStateRef.current = next;
    setGameState(next);
  }, []);

  const showCallout = useCallback((text: string, tone: 'gold' | 'green' | 'red' | 'sky', ms = 1750) => {
    if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current);
    setCallout({ text, tone });
    calloutTimerRef.current = setTimeout(() => setCallout(null), ms);
  }, []);

  useEffect(() => {
    return () => {
      PuttPuttAudio.stopMusic();
      if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (musicOn && screen === 'PLAY' && gameState?.phase === 'PLAY') {
      PuttPuttAudio.startMusic();
    } else {
      PuttPuttAudio.stopMusic();
    }
  }, [musicOn, screen, gameState?.phase]);

  const finalizeRound = useCallback(async (finishedState: PuttPuttState) => {
    const activeMatchId = matchIdRef.current;
    if (!activeMatchId || finalizedMatchRef.current === activeMatchId) return;
    finalizedMatchRef.current = activeMatchId;

    if (effectsOnRef.current) PuttPuttAudio.playRoundComplete();

    const standings = getPuttPuttStandings(finishedState.players);
    const winner = standings[0];
    if (!winner) return;

    try {
      await MatchService.finishMatch(activeMatchId, winner.id);
    } catch {
      // Non-fatal in offline/local sessions
    }

    if (activeMatchId.startsWith('local-')) return;

    const topAcePlayer = [...finishedState.players].sort((a, b) => b.holesInOne - a.holesInOne)[0];
    if (topAcePlayer && topAcePlayer.holesInOne > 0) {
      try {
        const isAceRec = await StatsService.updateRecord(
          'ARCADE_PUTT_PUTT',
          'MOST_HOLES_IN_ONE',
          topAcePlayer.id,
          topAcePlayer.holesInOne,
          activeMatchId
        );
        if (isAceRec) {
          SoundService.play('record');
          setRecordData({
            type: 'MOST_HOLES_IN_ONE',
            value: topAcePlayer.holesInOne,
            name: topAcePlayer.username,
            extraRecords: [],
          });
        }
      } catch {
        // Non-fatal
      }
    }
  }, []);

  const handleSquadReady = (squad: PlayerProfile[]) => {
    setSelectedSquad(
      squad.map((p) => ({
        id: String(p.id),
        username: p.username,
        avatar_url: p.avatar_url,
      }))
    );
    setScreen('SETUP');
  };

  const startRound = async (customSquad?: PuttPuttPlayerInput[]) => {
    const squad = customSquad || selectedSquad;
    if (squad.length === 0) return;

    const initial = createPuttPuttState(squad, holeCount, difficulty);
    setHistory([]);
    setHistoryDarts([]);
    syncVisitDarts([]);
    shotQueueRef.current = [];
    setPendingShot(null);
    setIsRolling(false);
    isRollingRef.current = false;
    setShowScorecard(false);
    setRecordData(null);
    finalizedMatchRef.current = null;
    syncGameState(initial);
    setScreen('PLAY');
    showCallout(`Hole 1 · ${initial.courses[0].name}`, 'sky', 1800);

    try {
      const id = await ArcadeService.createMultiplayerMatch(
        'ARCADE_PUTT_PUTT',
        squad.map((p) => p.id)
      );
      matchIdRef.current = id || `local-${Date.now()}`;
      setMatchId(matchIdRef.current);
    } catch {
      matchIdRef.current = `local-${Date.now()}`;
      setMatchId(matchIdRef.current);
    }
  };

  const fireShot = useCallback(
    (segment: string, ringOverride?: ShotRing) => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;

      const startingFreshTurn = current.needsTakeout || visitDartsRef.current.length >= PUTT_PUTT_DARTS_PER_TURN;

      // Clear takeout overlay seamlessly if a dart is thrown manually or from board
      if (current.needsTakeout) {
        syncGameState({ ...current, needsTakeout: false });
      }

      const prevVisitSnapshot = [...visitDartsRef.current];
      const thrownDart = segmentToDart(segment);
      const nextVisit = startingFreshTurn
        ? [thrownDart]
        : [...visitDartsRef.current.slice(0, PUTT_PUTT_DARTS_PER_TURN - 1), thrownDart];

      isRollingRef.current = true;
      setHistory((prev) => [...prev.slice(-24), current]);
      setHistoryDarts((prev) => [...prev.slice(-24), prevVisitSnapshot]);
      syncVisitDarts(nextVisit);
      shotCounterRef.current += 1;
      setPendingShot({
        id: shotCounterRef.current,
        segment,
        ringOverride,
      });
    },
    [syncGameState, syncVisitDarts]
  );

  const triggerDart = useCallback(
    (segment: string, ringOverride?: ShotRing) => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;

      if (isRollingRef.current) {
        // Queue rapid real-world darts so none are ever dropped while the ball is rolling
        if (shotQueueRef.current.length < 3) {
          shotQueueRef.current.push({ segment, ringOverride });
        }
        return;
      }

      fireShot(segment, ringOverride);
    },
    [fireShot]
  );

  const handleShotComplete = useCallback(
    (result: ShotResolvedPayload) => {
      isRollingRef.current = false;
      setIsRolling(false);

      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') {
        shotQueueRef.current = [];
        return;
      }

      const { next, holeAdvanced, outcomeLabel } = resolvePuttPuttShot(
        current,
        result.endX,
        result.endY,
        result.inCup,
        result.skippedCup
      );

      syncGameState(next);

      if (outcomeLabel) {
        const tone =
          outcomeLabel === 'HOLE IN ONE!' || outcomeLabel === 'EAGLE!'
            ? 'gold'
            : outcomeLabel.includes('SKIPPED') || outcomeLabel.includes('MAX CAP')
              ? 'red'
              : 'green';
        showCallout(outcomeLabel, tone, outcomeLabel === 'HOLE IN ONE!' ? 2400 : 1750);
      } else if (result.rawSegment === 'MISS') {
        showCallout('MISS · No movement', 'red', 1250);
      } else if (result.hitBumper) {
        showCallout('Bumper Bounce!', 'gold', 1100);
      } else if (result.hitSlingshot) {
        showCallout('Slingshot Snap!', 'red', 1100);
      } else if (result.hitBooster) {
        showCallout('Speed Boost!', 'sky', 1100);
      } else if (result.hitSand) {
        showCallout('In the Sand!', 'gold', 1200);
      } else if (holeAdvanced) {
        const nextCourse = next.courses[next.holeIndex];
        setTimeout(() => showCallout(`Hole ${next.holeIndex + 1} · ${nextCourse.name}`, 'sky', 1800), 500);
      }

      if (next.phase === 'ROUND_COMPLETE') {
        shotQueueRef.current = [];
        void finalizeRound(next);
        return;
      }

      // Immediately play the next queued dart (if any) once the previous shot settles
      if (holeAdvanced) {
        shotQueueRef.current = [];
        return;
      }
      const queued = shotQueueRef.current.shift();
      if (queued) {
        setTimeout(() => {
          const latest = gameStateRef.current;
          if (latest && latest.phase === 'PLAY' && !isRollingRef.current) {
            fireShot(queued.segment, queued.ringOverride);
          }
        }, 180);
      }
    },
    [finalizeRound, fireShot, showCallout, syncGameState]
  );

  const handleUndo = () => {
    if (isRolling || history.length === 0) return;
    shotQueueRef.current = [];
    const prev = history[history.length - 1];
    const prevDarts = historyDarts[historyDarts.length - 1] ?? [];
    setHistory((h) => h.slice(0, -1));
    setHistoryDarts((d) => d.slice(0, -1));
    syncVisitDarts(prevDarts);
    setPendingShot(null);
    syncGameState({ ...prev, needsTakeout: false });
    showCallout('Dart undone', 'sky', 950);
  };

  const handleNextOrClearTakeout = () => {
    const current = gameStateRef.current;
    if (!current || isRolling) return;
    if (current.needsTakeout) {
      syncVisitDarts([]);
      syncGameState({ ...current, needsTakeout: false });
      return;
    }
    // Skip remaining darts for active player if players want to pass the turn manually
    if (current.phase === 'PLAY' && current.players.length > 1) {
      const copy = {
        ...current,
        players: current.players.map((p, i) =>
          i === current.activePlayerIndex ? { ...p, dartsThrownThisTurn: 0 } : p
        ),
        activePlayerIndex: (current.activePlayerIndex + 1) % current.players.length,
        needsTakeout: false,
      };
      // Find next unfinished player
      for (let offset = 1; offset <= copy.players.length; offset++) {
        const idx = (current.activePlayerIndex + offset) % copy.players.length;
        if (!copy.players[idx].finishedHole) {
          copy.activePlayerIndex = idx;
          break;
        }
      }
      syncVisitDarts([]);
      syncGameState(copy);
    }
  };

  // Live Autodarts integration (throws, inner/outer single power from camera coords, takeout & undo)
  useAutodarts({
    enabled: screen === 'PLAY' && gameState?.phase === 'PLAY',
    matchId: matchId || undefined,
    onThrow: (dart, payload) => {
      const seg = dart.raw || 'MISS';
      let ringOverride: ShotRing | undefined;
      if (dart.multiplier === 1 && dart.score >= 1 && dart.score <= 20 && payload.coords) {
        const radius = Math.hypot(payload.coords.x, payload.coords.y);
        ringOverride = radius > 0.56 ? 'OUTER' : 'INNER';
      }
      triggerDart(seg, ringOverride);
    },
    onTakeout: () => {
      const current = gameStateRef.current;
      if (current?.needsTakeout) {
        syncVisitDarts([]);
        syncGameState({ ...current, needsTakeout: false });
      }
    },
    onReset: () => {
      handleUndo();
    },
  });

  const activeCourse = gameState ? gameState.courses[gameState.holeIndex] : null;
  const activePlayer = gameState ? gameState.players[gameState.activePlayerIndex] : null;
  const standings = useMemo(
    () => (gameState ? getPuttPuttStandings(gameState.players) : []),
    [gameState]
  );
  const totalPar = useMemo(
    () => (gameState ? gameState.courses.reduce((sum, c) => sum + c.par, 0) : 0),
    [gameState]
  );
  const skySrc = activeCourse?.skyTheme === 'golden' ? '/putt-putt/sky-golden.jpg' : '/putt-putt/sky-day.jpg';

  // ---------- SCREEN 1: SQUAD SELECT ----------
  if (screen === 'SQUAD') {
    return (
      <SquadSelect
        gameName="Putt Putt"
        minPlayers={1}
        maxPlayers={4}
        onStart={handleSquadReady}
        onCancel={() => router.push('/')}
      />
    );
  }

  // ---------- SCREEN 2: SETUP ----------
  if (screen === 'SETUP') {
    return (
      <div className="relative min-h-screen w-full overflow-hidden bg-[#2A8CE8] text-slate-900">
        <img
          src="/putt-putt/sky-day.jpg"
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_12%,rgba(255,250,205,0.28),transparent_48%)]" />

        <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-8">
          <div className="-mb-5 z-20">
            <PuttPuttLogo size="lg" />
          </div>

          <div className="w-full max-w-2xl rounded-[2rem] border-4 border-[#57C22E] bg-[#FFFDF2]/95 px-6 pb-8 pt-10 shadow-[0_24px_60px_rgba(12,56,105,0.38)] backdrop-blur-sm sm:px-10">
            <div className="text-center">
              <h1 className="font-arcade text-2xl font-black tracking-wide text-[#24661B] sm:text-3xl">
                Choose your round length
              </h1>
              <p className="mt-1 text-sm font-medium text-[#3E6A36]">
                {selectedSquad.map((p) => p.username).join(' · ')}
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PUTT_PUTT_HOLE_COUNTS.map((cnt) => {
                const active = holeCount === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setHoleCount(cnt)}
                    className={`rounded-2xl border-2 px-4 py-3.5 text-center font-arcade text-xl font-black tracking-wide transition cursor-pointer ${
                      active
                        ? 'border-[#D9820B] bg-[#F7B928] text-[#2F1E00] shadow-[0_4px_0_#C97808]'
                        : 'border-[#DCE8C8] bg-white text-[#1E4B19] hover:border-[#8AD162] hover:bg-[#F4FCEB]'
                    }`}
                  >
                    {cnt} holes
                  </button>
                );
              })}
            </div>

            <h2 className="mt-7 text-center font-arcade text-2xl font-black tracking-wide text-[#24661B]">
              Choose your difficulty
            </h2>

            <div className="mt-4 grid grid-cols-3 gap-3">
              {(['EASY', 'MEDIUM', 'HARD'] as PuttPuttDifficulty[]).map((diffKey) => {
                const active = difficulty === diffKey;
                return (
                  <button
                    key={diffKey}
                    type="button"
                    onClick={() => setDifficulty(diffKey)}
                    className={`rounded-2xl border-2 px-4 py-3.5 font-arcade text-xl font-black tracking-wide transition cursor-pointer ${
                      active
                        ? 'border-[#D9820B] bg-[#F7B928] text-[#2F1E00] shadow-[0_4px_0_#C97808]'
                        : 'border-[#DCE8C8] bg-white text-[#1E4B19] hover:border-[#8AD162] hover:bg-[#F4FCEB]'
                    }`}
                  >
                    {PUTT_PUTT_DIFFICULTIES[diffKey].label}
                  </button>
                );
              })}
            </div>

            <p className="mt-4 text-center text-sm font-semibold text-[#315D2B]">
              {PUTT_PUTT_DIFFICULTIES[difficulty].summary}
            </p>
            <p className="mt-1 text-center text-xs font-medium text-[#5B7F55]">
              3 darts per turn · {PUTT_PUTT_MAX_STROKES}-stroke cap per hole · Lowest total wins
            </p>

            <div className="mt-7 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => void startRound()}
                className="w-full max-w-xs rounded-2xl border-2 border-[#2A7F15] bg-[#4AC226] px-8 py-4 font-arcade text-2xl font-black uppercase tracking-wider text-white shadow-[0_5px_0_#246E12] transition hover:brightness-105 active:translate-y-0.5 cursor-pointer"
              >
                Start Round
              </button>
              <div className="flex items-center gap-5 text-xs font-bold text-[#3E6A36]">
                <button
                  type="button"
                  onClick={() => setScreen('SQUAD')}
                  className="hover:underline cursor-pointer"
                >
                  Change Players
                </button>
                <span aria-hidden="true">·</span>
                <Link href="/" className="hover:underline">
                  Main Menu
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- SCREEN 3: PLAY & ROUND COMPLETE ----------
  if (!gameState || !activeCourse || !activePlayer) return null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#2A8CE8] text-white">
      {/* Sunlit Sky Backdrop */}
      <img
        src={skySrc}
        alt=""
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
      />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="animate-sunbeam-spin absolute -left-1/3 -top-1/2 h-[180%] w-[180%] opacity-20"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg, rgba(255,255,220,0.45) 14deg, transparent 28deg, transparent 58deg, rgba(255,255,220,0.35) 72deg, transparent 86deg)',
          }}
        />
      </div>

      {/* Main Play Stage */}
      {gameState.phase === 'PLAY' && (
        <>
          <div className="absolute inset-0 pb-16 pt-2">
            <PuttPuttStage
              course={activeCourse}
              difficulty={gameState.difficulty}
              players={gameState.players}
              activePlayerIndex={gameState.activePlayerIndex}
              pendingShot={pendingShot}
              effectsOn={effectsOn}
              radarInteractive={!isRolling}
              onManualDart={triggerDart}
              onShotComplete={handleShotComplete}
              onRollingChange={setIsRolling}
            />
          </div>

          {/* Top-Left HUD: Brand, Autodarts status & player cards */}
          <div className="pointer-events-none absolute left-4 top-3 z-20 flex flex-col gap-2">
            <div className="pointer-events-auto flex flex-col items-start gap-1.5">
              <PuttPuttLogo size="sm" />
              <div className="scale-90 origin-left">
                <AutodartsStatusBadge />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {gameState.players.map((pl, idx) => {
                const isTurn = idx === gameState.activePlayerIndex;
                const dartsLeft = Math.max(0, PUTT_PUTT_DARTS_PER_TURN - pl.dartsThrownThisTurn);
                return (
                  <div
                    key={pl.id}
                    className={`flex min-w-[235px] items-center justify-between gap-3 rounded-xl border px-3 py-2 backdrop-blur-md transition ${
                      isTurn
                        ? 'border-[#86EFAC] bg-[#0F352E]/92 shadow-[0_6px_18px_rgba(12,56,42,0.45)]'
                        : 'border-white/20 bg-[#0F2938]/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-white/80"
                        style={{ backgroundColor: pl.color }}
                      />
                      {pl.avatar_url && (
                        <img
                          src={pl.avatar_url}
                          alt={pl.username}
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 shrink-0 rounded-full border border-white/40 object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold leading-tight text-white">
                          {pl.username}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-white/75 tabular-nums">
                          <span>Total: {pl.totalStrokes}</span>
                          {isTurn && !pl.finishedHole && (
                            <div className="flex items-center gap-1" aria-label={`${dartsLeft} darts left`}>
                              {[0, 1, 2].map((d) => (
                                <span
                                  key={d}
                                  className={`h-2 w-2 rounded-full ${
                                    d < dartsLeft ? 'bg-amber-300' : 'bg-white/20'
                                  }`}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`shrink-0 rounded-lg border px-2.5 py-1 text-center tabular-nums leading-none ${
                        pl.finishedHole
                          ? 'border-emerald-300/60 bg-emerald-500/25 text-emerald-200'
                          : isTurn
                            ? 'border-amber-300/70 bg-amber-400/20 text-amber-200'
                            : 'border-white/15 bg-white/10 text-white/85'
                      }`}
                    >
                      <span className="block text-[9px] font-black uppercase tracking-wider opacity-85">
                        {pl.finishedHole ? 'Sunk' : 'Stroke'}
                      </span>
                      <span className="font-arcade text-2xl font-black leading-none text-white">
                        {pl.strokesOnHole}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top-Right HUD: Hole Info & Scorecard Toggle */}
          <div className="absolute right-4 top-3 z-20 flex flex-col items-end gap-2">
            <div className="rounded-2xl border border-white/25 bg-[#0F2938]/88 px-4 py-3 text-right shadow-xl backdrop-blur-md">
              <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300 tabular-nums">
                Hole {String(gameState.holeIndex + 1).padStart(2, '0')} /{' '}
                {String(gameState.holeCount).padStart(2, '0')} · {PUTT_PUTT_DIFFICULTIES[gameState.difficulty].label}
              </div>
              <div className="font-arcade text-2xl font-black leading-tight text-white">
                {activeCourse.name}
              </div>
              <div className="mt-1 flex items-center justify-end gap-2 border-t border-white/15 pt-1 text-xs font-bold tabular-nums">
                <span className="text-amber-200">Par {activeCourse.par}</span>
                <span className="text-white/30">·</span>
                <span className="text-emerald-300">
                  {activePlayer.username}: Stroke {activePlayer.strokesOnHole}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] font-medium text-white/75">
                {activeCourse.tip} · Bull = soft putt
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowScorecard((v) => !v)}
              className="flex items-center gap-1.5 rounded-xl border border-white/25 bg-[#0F2938]/85 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md transition hover:bg-[#163B50] cursor-pointer"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Scorecard
            </button>
          </div>

          {/* Top-Center 3-Dart Placeholder Bar (Matches All Other Games) */}
          <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex flex-col items-center gap-2 px-4">
            <div className="pointer-events-auto w-full max-w-[540px] lg:max-w-[min(560px,calc(100vw-540px))]">
              <VisitDartsBar
                darts={visitDarts}
                canUndo={!isRolling && history.length > 0}
                onUndoLast={handleUndo}
                awaitingTakeout={gameState.needsTakeout}
                onNextTurn={handleNextOrClearTakeout}
                compact
              />
            </div>

            {gameState.needsTakeout && !isRolling && (
              <button
                type="button"
                onClick={handleNextOrClearTakeout}
                className="pointer-events-auto flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-[#0F2938]/95 px-4 py-1.5 shadow-2xl backdrop-blur-md cursor-pointer"
              >
                <span className="font-arcade text-lg font-black uppercase tracking-wide text-amber-300">
                  Pull your darts
                </span>
                <span className="text-xs font-semibold text-white">
                  Next up: {activePlayer.username}
                </span>
                <span className="rounded-lg bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase text-slate-950">
                  Ready
                </span>
              </button>
            )}

            {callout && (
              <div
                className={`rounded-2xl border-2 px-6 py-2 font-arcade text-3xl font-black uppercase tracking-wider shadow-2xl backdrop-blur-md ${
                  callout.tone === 'gold'
                    ? 'border-amber-200 bg-amber-500/95 text-slate-950'
                    : callout.tone === 'green'
                      ? 'border-emerald-200 bg-emerald-600/95 text-white'
                      : callout.tone === 'red'
                        ? 'border-rose-200 bg-rose-600/95 text-white'
                        : 'border-sky-200 bg-[#0F2938]/92 text-sky-200'
                }`}
              >
                {callout.text}
              </div>
            )}
          </div>

          {/* Scorecard Drawer */}
          {showScorecard && (
            <div className="absolute right-4 top-40 z-40 w-[340px] max-w-[92vw] rounded-2xl border border-white/25 bg-[#0F2938]/95 p-4 shadow-2xl backdrop-blur-lg">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-arcade text-xl font-black text-white">Scorecard</h3>
                <button
                  type="button"
                  onClick={() => setShowScorecard(false)}
                  className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
                  aria-label="Close scorecard"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-white/15 text-white/60">
                      <th className="py-1.5 pr-2">Hole</th>
                      <th className="py-1.5 pr-2">Par</th>
                      {gameState.players.map((p) => (
                        <th key={p.id} className="truncate py-1.5 px-1 text-right text-white">
                          {p.username.slice(0, 6)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {gameState.courses.map((c, hi) => (
                      <tr
                        key={c.id}
                        className={`border-b border-white/10 ${
                          hi === gameState.holeIndex ? 'bg-emerald-500/20' : ''
                        }`}
                      >
                        <td className="py-1.5 pr-2 font-semibold text-white/90">
                          {hi + 1}. {c.name.slice(0, 12)}
                        </td>
                        <td className="py-1.5 pr-2 text-white/60">{c.par}</td>
                        {gameState.players.map((p) => (
                          <td key={p.id} className="py-1.5 px-1 text-right font-bold text-white">
                            {p.holeScores[hi] ?? (hi === gameState.holeIndex && p.strokesOnHole > 0 ? `${p.strokesOnHole}*` : '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-white/25 font-black text-amber-300">
                      <td className="pt-2">Total</td>
                      <td className="pt-2">{totalPar}</td>
                      {gameState.players.map((p) => (
                        <td key={p.id} className="pt-2 px-1 text-right">
                          {p.totalStrokes}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Always-Accessible Bottom-Center Arcade Numpad with Handle */}
          <div className="pointer-events-none fixed inset-x-0 bottom-12 z-40 flex justify-center lg:bottom-0">
            <div className="pointer-events-auto w-full max-w-lg flex justify-center">
              <ArcadeNumpad
                activeGooierName={activePlayer.username}
                dartsThrownCount={activePlayer.dartsThrownThisTurn}
                canUndo={history.length > 0}
                awaitingTakeout={gameState.needsTakeout}
                onUndo={handleUndo}
                onEndTurn={handleNextOrClearTakeout}
                color="#4AC226"
                onThrow={(score, mult) => {
                  if (mult <= 0 || score === 0) triggerDart('MISS');
                  else if (score === 25 && mult === 2) triggerDart('BULL');
                  else if (score === 25) triggerDart('25');
                  else {
                    const p = mult === 3 ? 'T' : mult === 2 ? 'D' : 'S';
                    triggerDart(`${p}${score}`);
                  }
                }}
              />
            </div>
          </div>
        </>
      )}

      {/* Round Complete Podium */}
      {gameState.phase === 'ROUND_COMPLETE' && (
        <div className="relative z-20 flex h-full w-full flex-col items-center justify-center px-4 pb-20 pt-8">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border-2 border-white/30 bg-[#0D4E42]/92 px-6 py-8 text-center shadow-2xl backdrop-blur-md">
            <Crown className="mx-auto mb-2 h-10 w-10 text-amber-300" />
            <h1 className="font-arcade text-5xl font-black tracking-wide text-white sm:text-6xl">
              {standings[0]?.username} wins!
            </h1>
            <p className="mt-1 text-base font-semibold text-emerald-100 tabular-nums">
              {standings[0]?.totalStrokes} strokes ({formatScoreToPar(standings[0]?.totalStrokes || 0, totalPar)}) ·{' '}
              {gameState.holeCount} holes · {PUTT_PUTT_DIFFICULTIES[gameState.difficulty].label}
            </p>
          </div>

          <div className="mt-5 w-full max-w-2xl space-y-2">
            <div className="flex items-center justify-between px-4 text-xs font-bold uppercase tracking-wider text-white/85">
              <span>Rank · Player</span>
              <span>Hole in ones · Total Strokes</span>
            </div>
            {standings.map((pl, idx) => (
              <div
                key={pl.id}
                className={`flex items-center justify-between rounded-2xl border px-4 py-3 shadow-lg backdrop-blur-md ${
                  idx === 0
                    ? 'border-emerald-300 bg-[#0E6D54]/92 text-white'
                    : 'border-white/15 bg-[#0F2938]/88 text-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-arcade text-2xl font-black text-amber-300 tabular-nums w-8">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/80"
                    style={{ backgroundColor: pl.color }}
                  />
                  {pl.avatar_url && (
                    <img
                      src={pl.avatar_url}
                      alt={pl.username}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-full border border-white/40 object-cover"
                    />
                  )}
                  <span className="truncate text-lg font-bold">{pl.username}</span>
                  {idx === 0 && (
                    <span className="text-xs font-black uppercase tracking-wider text-emerald-200">
                      Winner
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-5 tabular-nums">
                  <span className="flex items-center gap-1 text-sm font-bold text-amber-200">
                    <Flag className="h-3.5 w-3.5" />
                    {pl.holesInOne}
                  </span>
                  <span className="font-arcade text-3xl font-black text-white">
                    {pl.totalStrokes}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => void startRound(selectedSquad)}
              className="rounded-2xl border-2 border-[#2A7F15] bg-[#4AC226] px-8 py-3 font-arcade text-2xl font-black uppercase tracking-wide text-white shadow-xl transition hover:brightness-105 cursor-pointer"
            >
              Play Again
            </button>
            <button
              type="button"
              onClick={() => setScreen('SETUP')}
              className="rounded-2xl border border-white/30 bg-[#0F2938]/90 px-7 py-3 font-arcade text-2xl font-black uppercase tracking-wide text-white shadow-xl transition hover:bg-[#173E54] cursor-pointer"
            >
              New Course
            </button>
            <Link
              href="/"
              className="rounded-2xl border border-white/30 bg-[#0F2938]/90 px-7 py-3 font-arcade text-2xl font-black uppercase tracking-wide text-white shadow-xl transition hover:bg-[#173E54]"
            >
              Main Menu
            </Link>
          </div>
        </div>
      )}

      {/* Bottom Dock Controls */}
      <div className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-between gap-2 border-t border-white/15 bg-[#0C2434]/92 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setMusicOn((v) => !v)}
            className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              musicOn
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-white/20 bg-white/10 text-white/85 hover:bg-white/20'
            }`}
          >
            <Music className="h-3.5 w-3.5" />
            Music: {musicOn ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setEffectsOn((v) => !v)}
            className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              effectsOn
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-white/20 bg-white/10 text-white/85 hover:bg-white/20'
            }`}
          >
            {effectsOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            SFX: {effectsOn ? 'On' : 'Off'}
          </button>

          <Link
            href="/"
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/20"
          >
            <Home className="h-3.5 w-3.5" />
            Main Menu
          </Link>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleNextOrClearTakeout}
            disabled={isRolling || gameState.phase !== 'PLAY'}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/20 disabled:opacity-40 cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Next
          </button>
          <button
            type="button"
            onClick={() => void startRound(selectedSquad)}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/20 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={isRolling || history.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/20 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Correct Dart
          </button>
        </div>
      </div>

      {/* Bar Records Celebration Modal */}
      <NewRecordModal
        show={Boolean(recordData)}
        type={recordData?.type || 'LOWEST_SCORE'}
        value={recordData?.value || 0}
        playerName={recordData?.name || ''}
        extraRecords={recordData?.extraRecords || []}
        onClose={() => setRecordData(null)}
      />
    </div>
  );
}
