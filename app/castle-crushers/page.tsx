'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Castle,
  Crown,
  Flame,
  Home,
  RotateCcw,
  SkipForward,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SquadSelect } from '@/components/SquadSelect';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { ReactionOverlay } from '@/components/ReactionOverlay';
import { NewRecordModal, type BrokenRecordEntry } from '@/components/NewRecordModal';
import {
  CastleCrushersStage,
  type ActiveCastleShot,
  type CastleShotResult,
} from '@/components/CastleCrushersStage';
import {
  CASTLE_BLUEPRINTS,
  CASTLE_DARTS_PER_TURN,
  CASTLE_MAX_DARTS_PER_LEVEL,
  CASTLE_TOTAL_LEVELS,
  advanceCastleTurn,
  applyCastleShotResult,
  createCastleGameState,
  getCastleBlueprint,
  getStandings,
  type CastleGameState,
  type CastlePlayerInput,
} from '@/lib/engines/castleCrushers';
import { CastleCrushersAudio } from '@/lib/services/castleCrushersAudio';
import { SoundService } from '@/lib/services/soundService';
import { GifService } from '@/lib/services/gifService';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import type { PlayerProfile } from '@/lib/services/profileService';
import type { Dart } from '@/types/schema';

type ScreenStep = 'SQUAD' | 'PLAY';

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
  const m = clean.match(/^([SDT])(\d{1,2})$/);
  if (m) {
    const prefix = m[1];
    const num = Number(m[2]);
    return {
      score: num,
      multiplier: prefix === 'T' ? 3 : prefix === 'D' ? 2 : 1,
      raw: `${prefix}${num}`,
    };
  }
  const numOnly = Number(clean);
  if (Number.isFinite(numOnly) && numOnly >= 1 && numOnly <= 20) {
    return { score: numOnly, multiplier: 1, raw: `S${numOnly}` };
  }
  return { score: 0, multiplier: 0, raw: clean };
}

function formatOrdinal(rank: number): string {
  if (rank === 1) return '1ST';
  if (rank === 2) return '2ND';
  if (rank === 3) return '3RD';
  return `${rank}TH`;
}

export default function CastleCrushersPage() {
  const router = useRouter();
  const [screen, setScreen] = useState<ScreenStep>('SQUAD');
  const [selectedSquad, setSelectedSquad] = useState<CastlePlayerInput[]>([]);
  const [effectsOn, setEffectsOn] = useState(true);

  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<CastleGameState | null>(null);
  const [history, setHistory] = useState<CastleGameState[]>([]);
  const [visitDarts, setVisitDarts] = useState<Dart[]>([]);
  const [historyDarts, setHistoryDarts] = useState<Dart[][]>([]);

  const [pendingShot, setPendingShot] = useState<ActiveCastleShot | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [undoCounter, setUndoCounter] = useState(0);
  const [liveShotScore, setLiveShotScore] = useState(0);
  const [liveShotBlocks, setLiveShotBlocks] = useState(0);

  const [callout, setCallout] = useState<{ text: string; sub?: string; tone: 'gold' | 'red' | 'slate' } | null>(null);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{
    type: string;
    value: number;
    name: string;
    extraRecords: BrokenRecordEntry[];
  } | null>(null);

  const shotCounterRef = useRef(0);
  const castleKeyRef = useRef(0);
  const shotQueueRef = useRef<Array<{ segment: string; coords?: { x: number; y: number } | null }>>([]);
  const gameStateRef = useRef<CastleGameState | null>(null);
  const visitDartsRef = useRef<Dart[]>([]);
  const matchIdRef = useRef<string | null>(null);
  const isBusyRef = useRef(false);
  const pendingTakeoutRef = useRef(false);
  const autoTakeoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const effectsOnRef = useRef(effectsOn);
  const finalizedMatchRef = useRef<string | null>(null);
  const calloutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    effectsOnRef.current = effectsOn;
  }, [effectsOn]);

  useEffect(() => {
    isBusyRef.current = isBusy;
  }, [isBusy]);

  useEffect(() => {
    return () => {
      if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current);
      if (autoTakeoutTimerRef.current) clearTimeout(autoTakeoutTimerRef.current);
    };
  }, []);

  const syncGameState = useCallback((next: CastleGameState | null) => {
    gameStateRef.current = next;
    setGameState(next);
  }, []);

  const syncVisitDarts = useCallback((next: Dart[]) => {
    visitDartsRef.current = next;
    setVisitDarts(next);
  }, []);

  const showCallout = useCallback((text: string, sub?: string, tone: 'gold' | 'red' | 'slate' = 'gold', ms = 1900) => {
    if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current);
    setCallout({ text, sub, tone });
    calloutTimerRef.current = setTimeout(() => setCallout(null), ms);
  }, []);

  const finalizeMatch = useCallback(async (finalState: CastleGameState) => {
    const activeMatchId = matchIdRef.current;
    if (!activeMatchId || finalizedMatchRef.current === activeMatchId) return;
    finalizedMatchRef.current = activeMatchId;

    if (effectsOnRef.current) CastleCrushersAudio.playVictory();
    setReactionUrl(GifService.getRandomGifUrl('WINNER'));

    const ranked = getStandings(finalState.players);
    const winner = ranked[0];
    if (!winner) return;

    try {
      await MatchService.finishMatch(activeMatchId, winner.id);
    } catch {
      // Non-fatal in local/offline sessions
    }

    if (activeMatchId.startsWith('local-')) return;

    const broken: Array<BrokenRecordEntry & { playerName: string }> = [];
    if (winner.totalScore > 0) {
      try {
        const isHigh = await StatsService.updateRecord(
          'ARCADE_CASTLE_CRUSHERS',
          'HIGHEST_SCORE',
          winner.id,
          winner.totalScore,
          activeMatchId
        );
        if (isHigh) {
          broken.push({
            type: 'HIGHEST_SCORE',
            value: winner.totalScore,
            playerName: winner.username,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    const bestShotPlayer = [...finalState.players].sort((a, b) => b.bestSingleShot - a.bestSingleShot)[0];
    if (bestShotPlayer && bestShotPlayer.bestSingleShot > 0) {
      try {
        const isBest = await StatsService.updateRecord(
          'ARCADE_CASTLE_CRUSHERS',
          'BEST_SINGLE_SHOT',
          bestShotPlayer.id,
          bestShotPlayer.bestSingleShot,
          activeMatchId
        );
        if (isBest) {
          broken.push({
            type: 'BEST_SINGLE_SHOT',
            value: bestShotPlayer.bestSingleShot,
            playerName: bestShotPlayer.username,
            label: `Best Single Shot (${bestShotPlayer.username})`,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    if (broken.length > 0) {
      SoundService.play('record');
      setReactionUrl(GifService.getRandomGifUrl('RECORD'));
      setRecordData({
        type: broken[0].type,
        value: broken[0].value,
        name: broken[0].playerName,
        extraRecords: broken.slice(1).map(({ type, value, label }) => ({ type, value, label })),
      });
    }
  }, []);

  const handleSquadReady = (squad: PlayerProfile[]) => {
    const mapped = squad.map((p) => ({
      id: String(p.id),
      username: p.username,
      avatar_url: p.avatar_url,
    }));
    setSelectedSquad(mapped);
    void startMatch(mapped);
  };

  const startMatch = async (customSquad?: CastlePlayerInput[]) => {
    const squad = customSquad || selectedSquad;
    if (squad.length === 0) return;

    castleKeyRef.current += 1;
    const initial: CastleGameState = {
      ...createCastleGameState(squad),
      castleInstanceKey: castleKeyRef.current,
    };
    setHistory([]);
    setHistoryDarts([]);
    syncVisitDarts([]);
    shotQueueRef.current = [];
    pendingTakeoutRef.current = false;
    if (autoTakeoutTimerRef.current) {
      clearTimeout(autoTakeoutTimerRef.current);
      autoTakeoutTimerRef.current = null;
    }
    setPendingShot(null);
    setIsBusy(false);
    isBusyRef.current = false;
    setLiveShotScore(0);
    setLiveShotBlocks(0);
    setReactionUrl(null);
    setRecordData(null);
    finalizedMatchRef.current = null;
    syncGameState(initial);
    setScreen('PLAY');

    const bp = getCastleBlueprint(initial.currentLevel);
    showCallout(`Level 1 · ${bp.name}`, bp.subtitle, 'slate', 2200);

    try {
      const id = await ArcadeService.createMultiplayerMatch(
        'ARCADE_CASTLE_CRUSHERS',
        squad.map((p) => p.id)
      );
      matchIdRef.current = id || `local-${Date.now()}`;
      setMatchId(matchIdRef.current);
      await ArcadeService.saveGameState(matchIdRef.current, initial);
    } catch {
      matchIdRef.current = `local-${Date.now()}`;
      setMatchId(matchIdRef.current);
    }
  };

  const fireShot = useCallback(
    (segment: string, coords?: { x: number; y: number } | null) => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;

      const activeP = current.players[current.activePlayerIndex];
      if (
        !activeP ||
        current.needsTakeout ||
        current.levelFinished ||
        activeP.currentTurnDarts >= CASTLE_DARTS_PER_TURN ||
        activeP.totalLevelDarts >= CASTLE_MAX_DARTS_PER_LEVEL
      ) {
        return;
      }

      const prevVisitSnapshot = [...visitDartsRef.current];
      const dart = segmentToDart(segment);
      const nextVisit = [...visitDartsRef.current.slice(0, CASTLE_DARTS_PER_TURN - 1), dart];

      isBusyRef.current = true;
      setIsBusy(true);
      setHistory((prev) => [...prev.slice(-14), current]);
      setHistoryDarts((prev) => [...prev.slice(-14), prevVisitSnapshot]);
      syncVisitDarts(nextVisit);

      shotCounterRef.current += 1;
      setPendingShot({ id: shotCounterRef.current, segment, coords });
    },
    [syncVisitDarts]
  );

  const handleAdvanceTurn = useCallback(() => {
    const current = gameStateRef.current;
    if (!current || isBusyRef.current) return;
    if (current.phase === 'MATCH_COMPLETE') return;

    shotQueueRef.current = [];
    pendingTakeoutRef.current = false;
    if (autoTakeoutTimerRef.current) {
      clearTimeout(autoTakeoutTimerRef.current);
      autoTakeoutTimerRef.current = null;
    }
    setHistory([]);
    setHistoryDarts([]);
    syncVisitDarts([]);
    setLiveShotScore(0);
    setLiveShotBlocks(0);

    if (current.phase === 'LEVEL_CLEAR') {
      const resumed: CastleGameState = { ...current, phase: 'PLAY' };
      syncGameState(resumed);
      const bp = getCastleBlueprint(resumed.currentLevel);
      showCallout(`Level ${resumed.currentLevel} · ${bp.name}`, bp.subtitle, 'slate', 2000);
      return;
    }

    const wasFinishingPlayer = current.levelFinished;
    const prevActiveName = current.players[current.activePlayerIndex]?.username;
    const next = advanceCastleTurn(current);
    syncGameState(next);

    if (next.phase === 'MATCH_COMPLETE') {
      void finalizeMatch(next);
    } else if (next.phase === 'LEVEL_CLEAR') {
      if (effectsOnRef.current) CastleCrushersAudio.playLevelClear();
    } else if (!wasFinishingPlayer) {
      const stillPlayer = next.players[next.activePlayerIndex];
      const dartsLeft = Math.max(0, CASTLE_MAX_DARTS_PER_LEVEL - (stillPlayer?.totalLevelDarts ?? 0));
      showCallout(
        `${prevActiveName || 'Player'} · Keep crushing!`,
        `${dartsLeft} ${dartsLeft === 1 ? 'dart' : 'darts'} left on this castle`,
        'slate',
        1600
      );
    }

    const activeMatchId = matchIdRef.current;
    if (activeMatchId && !activeMatchId.startsWith('local-')) {
      void ArcadeService.saveGameState(activeMatchId, next);
    }
  }, [finalizeMatch, showCallout, syncGameState, syncVisitDarts]);

  const triggerDart = useCallback(
    (segment: string, coords?: { x: number; y: number } | null) => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;

      // If a real dart lands while takeout is pending (missed Pi takeout event),
      // seamlessly advance to the next player's fresh castle and play the dart.
      if (current.needsTakeout) {
        if (isBusyRef.current) return;
        handleAdvanceTurn();
        // Mark busy immediately so a rapid second dart queues behind this first dart
        isBusyRef.current = true;
        window.setTimeout(() => {
          const latest = gameStateRef.current;
          if (latest && latest.phase === 'PLAY' && !latest.needsTakeout) {
            fireShot(segment, coords);
          } else {
            isBusyRef.current = false;
          }
        }, 120);
        return;
      }

      if (isBusyRef.current) {
        if (shotQueueRef.current.length < 3) {
          shotQueueRef.current.push({ segment, coords });
        }
        return;
      }

      pendingTakeoutRef.current = false;
      fireShot(segment, coords);
    },
    [fireShot, handleAdvanceTurn]
  );

  const handleLiveScoreChange = useCallback((score: number, blocks: number) => {
    setLiveShotScore(score);
    setLiveShotBlocks(blocks);
  }, []);

  const handleShotComplete = useCallback(
    (result: CastleShotResult) => {
      isBusyRef.current = false;
      setIsBusy(false);
      setLiveShotScore(0);
      setLiveShotBlocks(0);

      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') {
        shotQueueRef.current = [];
        return;
      }

      const next = applyCastleShotResult(current, result);
      syncGameState(next);

      const activeMatchId = matchIdRef.current;
      if (activeMatchId && !activeMatchId.startsWith('local-')) {
        void ArcadeService.saveGameState(activeMatchId, next);
      }

      if (result.rawSegment === 'MISS') {
        showCallout(
          next.lastShotSummary?.hitDartCap ? 'Miss · 9/9 Darts' : 'Miss!',
          next.lastShotSummary?.hitDartCap ? 'Remove darts for next player' : 'No structural damage',
          'red',
          next.lastShotSummary?.hitDartCap ? 1900 : 1200
        );
      } else if (next.lastShotSummary?.clearedBonus) {
        setReactionUrl(GifService.getRandomGifUrl('BOOM'));
        showCallout(
          `+${next.lastShotSummary.score} · Crushed!`,
          'Castle destroyed! Bonus +150',
          'gold',
          2400
        );
      } else if (next.lastShotSummary?.hitDartCap) {
        showCallout(
          `+${result.shotScore} · 9/9 Darts`,
          'Max darts reached · Remove darts',
          'gold',
          2100
        );
      } else if (result.barrelsBlown >= 2) {
        setReactionUrl(GifService.getRandomGifUrl('BOOM'));
        showCallout(
          `+${next.lastShotSummary?.score ?? result.shotScore} · Chain ×${result.barrelsBlown}`,
          `${result.blocksAffected} pieces toppled`,
          'gold',
          2100
        );
      } else if (result.shotScore > 0) {
        const sub =
          result.barrelsBlown === 1
            ? `Barrel blast · ${result.blocksAffected} pieces`
            : `${result.blocksAffected} pieces toppled`;
        showCallout(`+${result.shotScore}`, sub, 'gold', 1500);
      } else {
        showCallout('Glancing Hit', 'Aim for barrels or arches', 'slate', 1300);
      }

      if (next.needsTakeout) {
        shotQueueRef.current = [];
        if (pendingTakeoutRef.current) {
          pendingTakeoutRef.current = false;
          if (autoTakeoutTimerRef.current) clearTimeout(autoTakeoutTimerRef.current);
          autoTakeoutTimerRef.current = setTimeout(() => {
            autoTakeoutTimerRef.current = null;
            const latest = gameStateRef.current;
            if (latest?.needsTakeout && !isBusyRef.current) {
              handleAdvanceTurn();
            }
          }, 700);
        }
        return;
      }

      const queued = shotQueueRef.current.shift();
      if (queued) {
        window.setTimeout(() => {
          const latest = gameStateRef.current;
          if (latest && latest.phase === 'PLAY' && !latest.needsTakeout && !isBusyRef.current) {
            fireShot(queued.segment, queued.coords);
          }
        }, 160);
      }
    },
    [fireShot, handleAdvanceTurn, showCallout, syncGameState]
  );

  const handleUndo = () => {
    if (isBusy || history.length === 0) return;
    shotQueueRef.current = [];
    pendingTakeoutRef.current = false;
    if (autoTakeoutTimerRef.current) {
      clearTimeout(autoTakeoutTimerRef.current);
      autoTakeoutTimerRef.current = null;
    }
    const prev = history[history.length - 1];
    const prevDarts = historyDarts[historyDarts.length - 1] ?? [];
    setHistory((h) => h.slice(0, -1));
    setHistoryDarts((d) => d.slice(0, -1));
    syncVisitDarts(prevDarts);
    syncGameState({ ...prev, needsTakeout: false });
    setUndoCounter((c) => c + 1);
    setLiveShotScore(0);
    setLiveShotBlocks(0);
    showCallout('Dart undone', undefined, 'slate', 950);
  };

  // Live Autodarts integration
  useAutodarts({
    enabled: screen === 'PLAY' && gameState?.phase === 'PLAY',
    matchId: matchId || undefined,
    onThrow: (dart, payload) => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;
      triggerDart(dart.raw || 'MISS', payload.coords || null);
    },
    onTakeout: () => {
      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;
      if (current.needsTakeout && !isBusyRef.current) {
        handleAdvanceTurn();
        return;
      }
      // If darts are pulled early while the 3rd cannonball/collapse animation is still finishing,
      // remember it and advance automatically once the final tumble completes.
      const activeP = current.players[current.activePlayerIndex];
      if (
        isBusyRef.current &&
        (current.needsTakeout || (activeP && activeP.currentTurnDarts >= CASTLE_DARTS_PER_TURN - 1))
      ) {
        pendingTakeoutRef.current = true;
      }
    },
    onReset: () => {
      handleUndo();
    },
  });

  const activeBlueprint = gameState ? getCastleBlueprint(gameState.currentLevel) : CASTLE_BLUEPRINTS[0];
  const activePlayer = gameState ? gameState.players[gameState.activePlayerIndex] : null;

  const playersRanked = useMemo(() => {
    if (!gameState) return [];
    const list = gameState.players.map((player, idx) => ({
      player,
      isActive: idx === gameState.activePlayerIndex,
    }));
    return [...list].sort((a, b) => {
      if (b.player.totalScore !== a.player.totalScore) return b.player.totalScore - a.player.totalScore;
      return a.player.username.localeCompare(b.player.username);
    });
  }, [gameState]);

  const fullStandings = useMemo(
    () => (gameState ? getStandings(gameState.players) : []),
    [gameState]
  );

  // ---------- SCREEN 1: SQUAD SELECT ----------
  if (screen === 'SQUAD') {
    return (
      <SquadSelect
        gameName="Castle Crushers"
        minPlayers={1}
        maxPlayers={6}
        onStart={handleSquadReady}
        onCancel={() => router.push('/')}
      />
    );
  }

  // ---------- SCREEN 2: LIVE 3D SIEGE ----------
  if (!gameState || !activePlayer) return null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#5d6e6c] text-white">
      {/* Isolated Full-Viewport 3D Destructible Castle Stage (zero backdrop-blur over WebGL) */}
      <div className="absolute inset-0">
        <CastleCrushersStage
          level={gameState.currentLevel}
          castleInstanceKey={gameState.castleInstanceKey}
          pendingShot={pendingShot}
          undoCounter={undoCounter}
          effectsOn={effectsOn}
          interactive={gameState.phase === 'PLAY' && !gameState.needsTakeout && !gameState.levelFinished && !isBusy}
          onManualDart={(seg, coords) => triggerDart(seg, coords)}
          onShotComplete={handleShotComplete}
          onLiveScoreChange={handleLiveScoreChange}
          onBusyChange={setIsBusy}
        />
      </div>

      {/* Top Header Strip (solid alpha dark surface, no blur over WebGL) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-3 border-b border-white/15 bg-[#12181a]/88 px-4 py-2">
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
          <Castle className="h-5 w-5 text-[#f4d08c]" />
          <div className="leading-none">
            <h1 className="font-arcade text-lg font-black uppercase tracking-wider text-[#f4ead8] whitespace-nowrap">
              Castle Crushers
            </h1>
            <p className="text-[10px] font-semibold text-[#c5d0cd] whitespace-nowrap tabular-nums">
              {gameState.players.length} {gameState.players.length === 1 ? 'player' : 'players'} · Crush castle or {CASTLE_MAX_DARTS_PER_LEVEL} darts max
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-3 shrink-0">
          <div className="hidden sm:block text-right leading-none tabular-nums">
            <p className="font-arcade text-lg font-black uppercase text-[#f4ead8] whitespace-nowrap">
              Level {gameState.currentLevel} / {CASTLE_TOTAL_LEVELS}
            </p>
            <p className="text-[10px] font-semibold text-[#d6c5ae] whitespace-nowrap">
              {activeBlueprint.name}
            </p>
          </div>
          <AutodartsStatusBadge />
        </div>
      </header>

      {/* Top-Center 3-Dart Placeholder Bar (compact so 5 / 20 / 1 stay clear!) */}
      {gameState.phase === 'PLAY' && (
        <div className="pointer-events-none fixed inset-x-0 top-[54px] z-20 flex flex-col items-center gap-2 px-4">
          <div className="pointer-events-auto w-full max-w-[440px]">
            <VisitDartsBar
              darts={visitDarts}
              canUndo={!isBusy && history.length > 0}
              onUndoLast={handleUndo}
              awaitingTakeout={gameState.needsTakeout}
              onNextTurn={handleAdvanceTurn}
              compact
            />
          </div>

          {/* Live tumbling shot score ticker right as blocks collapse & barrels explode */}
          {liveShotScore > 0 && (
            <div className="rounded-xl border-2 border-[#ffdf5c] bg-[#1b1710]/95 px-5 py-1.5 text-center shadow-2xl">
              <p className="font-arcade text-4xl font-black uppercase leading-none tracking-wide text-[#ffdf5c] tabular-nums">
                +{liveShotScore}
              </p>
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200/90 leading-none tabular-nums">
                {liveShotBlocks} {liveShotBlocks === 1 ? 'piece' : 'pieces'} tumbling
              </p>
            </div>
          )}

          {liveShotScore === 0 && callout && (
            <div
              className={`rounded-xl border px-5 py-1.5 text-center shadow-xl ${
                callout.tone === 'gold'
                  ? 'border-[#f4d08c] bg-[#1e1a12]/95 text-[#f7dca3]'
                  : callout.tone === 'red'
                    ? 'border-rose-400 bg-[#2a1214]/95 text-rose-200'
                    : 'border-white/25 bg-[#12181a]/92 text-[#f4ead8]'
              }`}
            >
              <p className="font-arcade text-2xl font-black uppercase leading-none tracking-wide tabular-nums">
                {callout.text}
              </p>
              {callout.sub && (
                <p className="mt-0.5 text-[11px] font-semibold opacity-85 leading-none">
                  {callout.sub}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Upper-Left Live Player Rank Cards — large TV-readable sizing, ZERO scrollbars */}
      {gameState.phase === 'PLAY' && (
        <aside className="pointer-events-none fixed left-3 top-[66px] z-20 flex w-[256px] flex-col gap-2.5 overflow-visible sm:left-5 sm:w-[292px]">
          {playersRanked.map(({ player, isActive }, rankIdx) => {
            const rank = rankIdx + 1;
            const rankColor =
              rank === 1 ? 'bg-[#e5a837] text-black' : rank === 2 ? 'bg-[#cbd5e1] text-black' : 'bg-[#cd7f50] text-black';
            const compactStack = playersRanked.length >= 5;
            const displayTotal = player.totalScore + (isActive ? liveShotScore : 0);
            const displayLevel = player.currentLevelScore + (isActive ? liveShotScore : 0);

            return (
              <div
                key={player.id}
                className={`rounded-2xl border-2 shadow-xl transition-colors ${
                  compactStack ? 'px-3 py-2' : 'px-3.5 py-3'
                } ${
                  isActive
                    ? 'border-[#67c7c2] bg-[#132629]/95 shadow-[0_0_24px_rgba(103,199,194,0.3)]'
                    : 'border-white/20 bg-[#141a1d]/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {player.avatar_url && (
                      <img
                        src={player.avatar_url}
                        alt={player.username}
                        referrerPolicy="no-referrer"
                        className={`shrink-0 rounded-xl border-2 border-white/30 object-cover ${
                          compactStack ? 'h-10 w-10' : 'h-13 w-13 sm:h-14 sm:w-14'
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`truncate font-black uppercase leading-tight text-white ${
                          compactStack ? 'text-xs' : 'text-sm sm:text-base'
                        }`}
                      >
                        {player.username}
                      </p>
                      <p
                        className={`font-arcade font-black leading-none tabular-nums ${
                          isActive && liveShotScore > 0 ? 'text-[#ffdf5c]' : 'text-[#f4ead8]'
                        } ${compactStack ? 'text-3xl' : 'text-4xl sm:text-5xl'}`}
                      >
                        {displayTotal}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 self-start rounded-lg px-2 py-1 text-xs font-black leading-none ${rankColor}`}
                  >
                    {formatOrdinal(rank)}
                  </span>
                </div>

                {/* 3 Dart Attempt Circles + Live Level Score */}
                <div
                  className={`flex items-center justify-between border-t border-white/15 ${
                    compactStack ? 'mt-1.5 pt-1.5' : 'mt-2.5 pt-2'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {[0, 1, 2].map((slot) => {
                      const used = isActive ? slot < player.currentTurnDarts : false;
                      return (
                        <span
                          key={slot}
                          className={`rounded-full border-2 ${compactStack ? 'h-3.5 w-3.5' : 'h-4 w-4'} ${
                            used
                              ? 'border-white bg-white'
                              : isActive
                                ? 'border-[#67c7c2] bg-transparent'
                                : 'border-white/30 bg-transparent'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span
                    className={`font-bold tabular-nums ${compactStack ? 'text-[11px]' : 'text-xs sm:text-sm'} ${
                      isActive && liveShotScore > 0 ? 'text-[#ffdf5c]' : 'text-[#d4ddd9]'
                    }`}
                  >
                    {isActive
                      ? `${player.totalLevelDarts}/${CASTLE_MAX_DARTS_PER_LEVEL} darts · Lvl ${displayLevel}`
                      : `Best: ${player.bestSingleShot}`}
                  </span>
                </div>
              </div>
            );
          })}
        </aside>
      )}

      {/* Level Transition Overlay */}
      {gameState.phase === 'LEVEL_CLEAR' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/72 px-4">
          <div className="w-full max-w-lg rounded-3xl border-2 border-[#e5a837] bg-[#141a1d]/96 p-7 text-center shadow-2xl">
            <Trophy className="mx-auto mb-2 h-10 w-10 text-[#e5a837]" />
            <h2 className="font-arcade text-4xl font-black uppercase tracking-wide text-[#f4ead8]">
              Level {gameState.currentLevel}: {activeBlueprint.name}
            </h2>
            <p className="mt-1 text-sm text-[#c7d0ce]">
              {activeBlueprint.subtitle}
            </p>

            <div className="mt-5 space-y-2 text-left">
              {fullStandings.slice(0, 6).map((p, idx) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2 text-sm tabular-nums ${
                    idx === 0
                      ? 'border-[#e5a837]/70 bg-[#2a241b] text-white'
                      : 'border-white/10 bg-black/30 text-white/85'
                  }`}
                >
                  <span className="font-bold">
                    {formatOrdinal(idx + 1)} · {p.username}
                  </span>
                  <span className="font-arcade text-xl font-black text-[#f4d08c]">
                    {p.totalScore}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleAdvanceTurn}
              className="mt-6 w-full rounded-2xl border-2 border-[#b7322c] bg-[#d63636] py-3.5 font-arcade text-2xl font-black uppercase tracking-wider text-white transition hover:brightness-110 cursor-pointer"
            >
              Attack Level {gameState.currentLevel}
            </button>
          </div>
        </div>
      )}

      {/* Match Complete Podium */}
      {gameState.phase === 'MATCH_COMPLETE' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/78 px-4 pb-20">
          <div className="w-full max-w-xl rounded-3xl border-2 border-[#e5a837] bg-[#141a1d]/96 p-7 text-center shadow-2xl">
            <Crown className="mx-auto mb-2 h-11 w-11 text-[#e5a837]" />
            <h2 className="font-arcade text-5xl font-black uppercase tracking-wide text-[#f4ead8]">
              {fullStandings[0]?.username} wins!
            </h2>
            <p className="mt-1 text-sm font-semibold text-[#d6c5ae] tabular-nums">
              {fullStandings[0]?.totalScore} total pts · Best single shot: {fullStandings[0]?.bestSingleShot} pts
            </p>

            <div className="mt-5 max-h-64 space-y-2 overflow-y-auto text-left">
              {fullStandings.map((p, idx) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 tabular-nums ${
                    idx === 0
                      ? 'border-[#e5a837] bg-[#2c251a] text-white'
                      : 'border-white/10 bg-black/30 text-white/85'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-arcade text-lg font-black text-[#e5a837] w-9">
                      {formatOrdinal(idx + 1)}
                    </span>
                    {p.avatar_url && (
                      <img
                        src={p.avatar_url}
                        alt={p.username}
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 rounded-lg border border-white/25 object-cover"
                      />
                    )}
                    <span className="truncate font-bold">{p.username}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1 text-xs font-semibold text-amber-300">
                      <Flame className="h-3.5 w-3.5" />
                      {p.bestSingleShot}
                    </span>
                    <span className="font-arcade text-2xl font-black text-white">
                      {p.totalScore}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void startMatch(selectedSquad)}
                className="rounded-2xl border-2 border-[#b7322c] bg-[#d63636] py-3 font-arcade text-xl font-black uppercase text-white transition hover:brightness-110 cursor-pointer"
              >
                Rematch
              </button>
              <Link
                href="/"
                className="flex items-center justify-center rounded-2xl border border-white/25 bg-black/40 py-3 font-arcade text-xl font-black uppercase text-white transition hover:bg-white/10"
              >
                Main Menu
              </Link>
              <button
                type="button"
                onClick={() => setScreen('SQUAD')}
                className="col-span-2 rounded-2xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold uppercase tracking-wider text-white/85 transition hover:bg-white/10 cursor-pointer"
              >
                Change Players
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Always-Accessible Bottom-Center Collapsible Arcade Numpad with Handle */}
      {gameState.phase === 'PLAY' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-12 z-40 flex justify-center lg:bottom-0">
          <div className="pointer-events-auto flex w-full max-w-lg justify-center">
            <ArcadeNumpad
              activeGooierName={activePlayer.username}
              dartsThrownCount={activePlayer.currentTurnDarts}
              lastDarts={visitDarts}
              canUndo={!isBusy && history.length > 0}
              awaitingTakeout={gameState.needsTakeout}
              onUndo={handleUndo}
              onEndTurn={handleAdvanceTurn}
              color="#d63636"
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
      )}

      {/* Compact Bottom Utility Bar (no blur over WebGL) */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-between gap-2 border-t border-white/15 bg-[#12181a]/92 px-3 py-2 sm:px-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEffectsOn((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              effectsOn
                ? 'border-[#e5a837]/70 bg-[#2c251a] text-[#f4d08c]'
                : 'border-white/20 bg-white/5 text-white/80 hover:bg-white/10'
            }`}
          >
            {effectsOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            SFX: {effectsOn ? 'On' : 'Off'}
          </button>
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/10"
          >
            <Home className="h-3.5 w-3.5" />
            Main Menu
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAdvanceTurn}
            disabled={isBusy || gameState.phase !== 'PLAY'}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Next
          </button>
          <button
            type="button"
            onClick={() => void startMatch(selectedSquad)}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/10 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={isBusy || history.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
        </div>
      </footer>

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
      <NewRecordModal
        show={Boolean(recordData)}
        type={recordData?.type || 'HIGHEST_SCORE'}
        value={recordData?.value || 0}
        playerName={recordData?.name || ''}
        extraRecords={recordData?.extraRecords || []}
        onClose={() => setRecordData(null)}
      />
    </div>
  );
}
