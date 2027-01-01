'use client';

import { useRef, useState } from 'react';
import {
  BrandyEngine,
  HAPPY_HOUR_BONUS_ML,
  getActiveBrandyEvent,
  getBrandyEventProgress,
  type BrandyState,
} from '@/lib/engines/brandy';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { SoundService } from '@/lib/services/soundService';
import { GifService } from '@/lib/services/gifService';
import { SquadSelect } from '@/components/SquadSelect';
import { GameInfo } from '@/components/GameInfo';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { ReactionOverlay } from '@/components/ReactionOverlay';
import { NewRecordModal } from '@/components/NewRecordModal';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import { AlertTriangle, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

function AngryBartenderMiniBoard({ blockedNumbers }: { blockedNumbers: number[] }) {
  const blocked = new Set(blockedNumbers);
  const polar = (angle: number, radius: number) => {
    const rad = ((angle - 90) * Math.PI) / 180;
    return { x: 100 + radius * Math.cos(rad), y: 100 + radius * Math.sin(rad) };
  };

  return (
    <svg
      viewBox="0 0 200 200"
      className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 drop-shadow-[0_0_16px_rgba(244,63,94,0.55)] select-none"
      aria-label={`Avoid numbers ${blockedNumbers.join(', ')}`}
    >
      <circle cx="100" cy="100" r="97" fill="#120506" stroke="#fb7185" strokeWidth="2.5" />
      {BOARD_ORDER.map((num, i) => {
        const a0 = i * 18 - 9;
        const a1 = (i + 1) * 18 - 9;
        const isDark = i % 2 === 0;
        const isDanger = blocked.has(num);
        const pOuter0 = polar(a0, 77);
        const pOuter1 = polar(a1, 77);
        const pD0 = polar(a0, 69);
        const pD1 = polar(a1, 69);
        const pT0 = polar(a0, 49);
        const pT1 = polar(a1, 49);
        const pTi0 = polar(a0, 41);
        const pTi1 = polar(a1, 41);
        const labelPt = polar(i * 18, 87);

        return (
          <g key={num}>
            <path
              d={`M100,100 L${pOuter0.x},${pOuter0.y} A77,77 0 0,1 ${pOuter1.x},${pOuter1.y} Z`}
              fill={isDanger ? '#f43f5e' : isDark ? '#18181b' : '#e7dcc4'}
              stroke={isDanger ? '#fecdd3' : '#3f3f46'}
              strokeWidth={isDanger ? '1.2' : '0.6'}
            />
            <path
              d={`M${pOuter0.x},${pOuter0.y} A77,77 0 0,1 ${pOuter1.x},${pOuter1.y} L${pD1.x},${pD1.y} A69,69 0 0,0 ${pD0.x},${pD0.y} Z`}
              fill={isDanger ? '#be123c' : isDark ? '#991b1b' : '#166534'}
            />
            <path
              d={`M${pT0.x},${pT0.y} A49,49 0 0,1 ${pT1.x},${pT1.y} L${pTi1.x},${pTi1.y} A41,41 0 0,0 ${pTi0.x},${pTi0.y} Z`}
              fill={isDanger ? '#be123c' : isDark ? '#991b1b' : '#166534'}
            />
            <text
              x={labelPt.x}
              y={labelPt.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={isDanger ? '11.5' : '9'}
              fontWeight="900"
              fill={isDanger ? '#fda4af' : '#d4d4d8'}
            >
              {num}
            </text>
          </g>
        );
      })}
      <circle cx="100" cy="100" r="10" fill="#166534" stroke="#e4e4e7" strokeWidth="0.8" />
      <circle cx="100" cy="100" r="5" fill="#dc2626" stroke="#e4e4e7" strokeWidth="0.6" />
    </svg>
  );
}

type SquadMember = { id: string; username: string; avatar_url: string };

export default function BrandySpecialPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<BrandyState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{ type: string; value: number; name: string } | null>(null);
  const [selectedSquad, setSelectedSquad] = useState<SquadMember[]>([]);
  const [isPadExpanded, setIsPadExpanded] = useState(false);
  const [history, setHistory] = useState<BrandyState[]>([]);
  const matchIdRef = useRef<string | null>(null);
  const gameStateRef = useRef<BrandyState | null>(null);
  const router = useRouter();

  const syncMatchId = (id: string | null) => {
    matchIdRef.current = id;
    setMatchId(id);
  };

  const syncGameState = (state: BrandyState | null) => {
    gameStateRef.current = state;
    setGameState(state);
  };

  const handleStartGame = async (selectedPlayers: SquadMember[]) => {
    cancelTurnHold();
    setShowSquadSelect(false);
    setSelectedSquad(selectedPlayers);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    try {
      const cleaned = selectedPlayers.map(p => ({ 
        id: String(p.id), username: String(p.username), avatar_url: String(p.avatar_url) 
      }));
      
      const id = await ArcadeService.createMultiplayerMatch('ARCADE_BRANDY', cleaned.map(p => p.id));
      
      // The Engine now handles the random starting index on creation
      const initial = BrandyEngine.createInitialState(cleaned);
      
      syncMatchId(id);
      syncGameState(initial);
      await ArcadeService.saveGameState(id, initial);
      
      // No SoundService.play() here to ensure a silent start as requested
    } catch (err) { 
        console.error(err); 
    }
  };

  const advanceTurn = () => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId || current.phase !== 'PLAY' || current.isFinished) return;
    setHistory((prev) => [...prev.slice(-29), current]);
    const prevEvent = getActiveBrandyEvent(current);
    const nextState = BrandyEngine.endTurn(current);
    const nextEvent = getActiveBrandyEvent(nextState);
    if (nextEvent && nextEvent.startRound !== prevEvent?.startRound) {
      SoundService.play(nextEvent.type === 'HAPPY_HOUR' ? 'win' : 'bust');
    }
    syncGameState(nextState);
    void ArcadeService.saveGameState(activeMatchId, nextState);
  };

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(advanceTurn);

  const handleUndo = () => {
    const activeMatchId = matchIdRef.current;
    if (history.length === 0 || !activeMatchId) return;
    cancelTurnHold();
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    syncGameState(prevSnap);
    setReactionUrl(null);
    void ArcadeService.saveGameState(activeMatchId, prevSnap);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    syncMatchId(null);
    syncGameState(null);
    setShowSquadSelect(true);
  };

  const handleEndTurn = () => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId || current.phase !== 'PLAY' || current.isFinished) return;
    advanceImmediately();
  };

  const onThrow = async (score: number, multiplier: number, label: string) => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (
      !current ||
      !activeMatchId ||
      current.phase !== 'PLAY' ||
      current.isFinished ||
      isHoldingRef.current ||
      current.turnLocked ||
      current.dartsThrown.length >= 3
    ) {
      return;
    }
    setHistory((prev) => [...prev.slice(-29), current]);
    
    const nextState = BrandyEngine.handleThrow(current, { score, multiplier, raw: label });
    syncGameState(nextState);

    if (nextState.lastActionType === 'OVERPOUR') {
      SoundService.play('bust');
      setReactionUrl(GifService.getRandomGifUrl('BUST'));
    } else if (nextState.lastActionType === 'PENALTY') {
      SoundService.play('bust');
    } else if (nextState.lastActionType === 'CAP') {
      // Small fanfare only when a glass is capped
      SoundService.play('win'); 
    }

    if (nextState.isFinished && nextState.winnerId) {
      cancelTurnHold();
      await MatchService.finishMatch(activeMatchId, nextState.winnerId);
      const winner = nextState.players.find(p => p.id === nextState.winnerId);
      const wasBroken = winner
        ? await StatsService.updateRecord('ARCADE_BRANDY', 'FEWEST_DARTS', winner.id, winner.totalDarts, activeMatchId)
        : false;
      if (wasBroken && winner) {
        SoundService.play('record');
        setReactionUrl(GifService.getRandomGifUrl('RECORD'));
        setRecordData({ type: 'FEWEST_DARTS', value: winner.totalDarts, name: winner.username });
      } else {
        SoundService.play('win');
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
      }
    } else if (nextState.turnLocked || nextState.dartsThrown.length >= 3) {
      markTurnComplete();
    }
    await ArcadeService.saveGameState(activeMatchId, nextState);
  };

  useAutodarts({
    enabled: !gameState?.isFinished,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      const current = gameStateRef.current;
      if (
        current &&
        matchIdRef.current &&
        current.phase === 'PLAY' &&
        !current.isFinished &&
        !isHoldingRef.current &&
        !current.turnLocked &&
        current.dartsThrown.length < 3
      ) {
        void onThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      const current = gameStateRef.current;
      if (current && current.phase === 'PLAY' && current.dartsThrown.length > 0 && !current.isFinished) {
        requestTakeoutAdvance();
      }
    },
    onReset: () => {
      handleUndo();
    },
  });

  if (showSquadSelect) return (
    <div className="relative min-h-screen bg-black">
      <SquadSelect gameName="Brandy Special" minPlayers={1} maxPlayers={4} onStart={handleStartGame} onCancel={() => router.push('/')} />
      <div className="fixed bottom-10 right-10 z-[1000]">
        <GameInfo
          title="Brandy"
          color="#f59e0b"
          rules={[
            'Fill 4 glasses.',
            '1 pt = 10ml. Exact 500ml required.',
            'Overpour halves your glass.',
            'Happy Hour (2x, 2 rds): +20ml on every scoring hit.',
            'Angry Bartender (2x, 2 rds): 3 random numbers subtract from your glass.',
          ]}
        />
      </div>
    </div>
  );

  if (!gameState) return null;

  const currentPlayer = gameState.players[gameState.currentTurnIndex];
  const targetMl = gameState.targetMl || 500;
  const mlNeeded = Math.max(0, targetMl - currentPlayer.currentGlassMl);
  const activeEvent = getActiveBrandyEvent(gameState);
  const eventProgress = getBrandyEventProgress(gameState);
  const isHappyHour = activeEvent?.type === 'HAPPY_HOUR';
  const isAngryBartender = activeEvent?.type === 'ANGRY_BARTENDER';
  const happyHourBonus = isHappyHour ? activeEvent.bonusMl ?? HAPPY_HOUR_BONUS_ML : 0;
  const blockedNumbers = isAngryBartender ? activeEvent.blockedNumbers || [] : [];
  const effectiveMlNeeded = isHappyHour ? Math.max(0, mlNeeded - happyHourBonus) : mlNeeded;
  const lowPts = Math.floor(effectiveMlNeeded / 10);
  const highPts = Math.ceil(effectiveMlNeeded / 10);
  const ptsNeededLabel =
    effectiveMlNeeded % 10 === 0
      ? String(lowPts)
      : lowPts >= 1
        ? `${lowPts} OR ${highPts}`
        : `${highPts}`;
  const formatSingleDart = (pts: number): string | null => {
    if (pts >= 1 && pts <= 20) return `S${pts}`;
    if (pts === 25) return 'SBULL';
    if (pts === 50) return 'BULL';
    if (pts > 20 && pts <= 40 && pts % 2 === 0) return `D${pts / 2}`;
    if (pts > 20 && pts <= 60 && pts % 3 === 0) return `T${pts / 3}`;
    return null;
  };
  const getCapCallout = (neededMl: number): string | null => {
    if (neededMl <= 0) return null;
    if (neededMl % 10 === 0) {
      const dart = formatSingleDart(neededMl / 10);
      return dart ? `HIT ${dart} TO CAP` : null;
    }
    const lowDart = lowPts >= 1 ? formatSingleDart(lowPts) : null;
    const highDart = highPts >= 1 ? formatSingleDart(highPts) : null;
    if (lowDart && highDart) return `HIT ${lowDart} OR ${highDart} TO CAP`;
    if (highDart) return `HIT ${highDart} TO CAP`;
    if (lowDart) return `HIT ${lowDart} TO CAP`;
    return null;
  };
  const assistTarget = effectiveMlNeeded > 0 ? getCapCallout(effectiveMlNeeded) : null;
  const tickMarks = [100, 200, 300, 400].filter((ml) => ml < targetMl);

  return (
    <main className="h-screen w-full grid grid-rows-[60px_1fr_min-content] bg-[#050201] text-white overflow-hidden relative transition-all duration-500">
      
      {/* 1. HUD HEADER */}
      <div className="w-full flex justify-between items-center px-10 py-2 bg-black/40 border-b border-amber-900/20 z-20 shrink-0">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-6 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition">BACK TO BAR</Link>
        <div className="flex flex-col items-center leading-none">
          <h1 className="text-xl font-black italic tracking-[0.3em] uppercase text-amber-500">Brandy Special</h1>
          <span className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-200/70 mt-1 tabular-nums">
            ROUND {gameState.roundNumber || 1} &bull; {targetMl}ML MAX &bull; 1 PT = 10ML
          </span>
        </div>
        <AutodartsStatusBadge />
      </div>

      {/* 2. THE BAR STAGE */}
      <div className="relative z-10 flex flex-col items-center justify-center p-4 h-full overflow-hidden">
        <div className={`w-full max-w-[1800px] transition-all duration-1000 flex flex-col items-center h-full justify-around ${isPadExpanded ? 'scale-90' : 'scale-100'}`}>
            
            <div className="flex justify-center gap-6 mb-1">
                {gameState.players.map((p, idx) => (
                    <div key={p.id} className={`flex items-center gap-4 p-3 rounded-3xl border-2 transition-all duration-500 ${idx === gameState.currentTurnIndex ? 'border-amber-500 bg-amber-500/10 scale-105 shadow-lg' : 'opacity-30 grayscale'}`}>
                        <img src={p.avatar_url} className="w-12 h-12 rounded-full object-cover bg-black border-2 border-white/10" alt="" />
                        <div>
                            <p className="text-[10px] font-black uppercase text-amber-600 leading-none mb-1">{p.username}</p>
                            <p className="text-3xl font-black tabular-nums leading-none">{p.completedGlasses} / {gameState.totalGlasses}</p>
                        </div>
                    </div>
                ))}
            </div>

            <VisitDartsBar
              darts={gameState.dartsThrown}
              canUndo={history.length > 0}
              onUndoLast={handleUndo}
              awaitingTakeout={isHoldingTurn || Boolean(gameState.turnLocked) || gameState.dartsThrown.length >= 3}
              onNextTurn={handleEndTurn}
              compact
            />

            {/* SPECIAL EVENT BANNERS (Happy Hour / Angry Bartender) */}
            {isHappyHour && eventProgress && (
              <div className="w-full max-w-3xl px-4 animate-in fade-in zoom-in-95 duration-300">
                <div className="flex items-center justify-between gap-4 rounded-full border-2 border-emerald-400 bg-emerald-950/90 px-4 py-2 shadow-[0_0_32px_rgba(16,185,129,0.4)] backdrop-blur-md">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex flex-col items-center justify-center shrink-0">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-emerald-300 bg-emerald-500/20 text-emerald-300">
                        <Plus className="h-7 w-7" strokeWidth={3} />
                      </div>
                      <span className="mt-0.5 text-[9px] font-black uppercase tracking-widest text-emerald-300 leading-none">
                        Bonus
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-300 leading-none">
                        Happy Hour!
                      </p>
                      <p className="mt-0.5 font-arcade text-2xl sm:text-3xl font-black uppercase tracking-wide text-emerald-200 leading-none">
                        +{happyHourBonus} ml on every hit
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-emerald-100/80 leading-none">
                        Added automatically to each scoring dart
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 rounded-2xl border border-emerald-400/60 bg-black/45 px-3.5 py-1.5 text-center tabular-nums">
                    <p className="font-arcade text-lg font-black text-emerald-200 leading-none">
                      {eventProgress.dartsRemaining} {eventProgress.dartsRemaining === 1 ? 'dart' : 'darts'}
                    </p>
                    <p className="mt-0.5 text-[9px] font-black uppercase tracking-wider text-emerald-300/85 leading-none">
                      {eventProgress.roundsRemaining === 2 ? '2 rds left' : 'Final rd'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {isAngryBartender && eventProgress && (
              <div className="w-full max-w-4xl px-4 flex items-center justify-center gap-3 animate-in fade-in zoom-in-95 duration-300">
                <AngryBartenderMiniBoard blockedNumbers={blockedNumbers} />
                <div className="flex flex-1 max-w-2xl items-center justify-between gap-4 rounded-full border-2 border-rose-500 bg-rose-950/92 px-4 py-2 shadow-[0_0_32px_rgba(244,63,94,0.42)] backdrop-blur-md">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex flex-col items-center justify-center shrink-0">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-rose-400 bg-rose-500/20 text-rose-300">
                        <AlertTriangle className="h-6 w-6" strokeWidth={2.75} />
                      </div>
                      <span className="mt-0.5 text-[9px] font-black uppercase tracking-widest text-rose-300 leading-none">
                        Danger
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-[0.24em] text-rose-300 leading-none">
                        Angry Bartender
                      </p>
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="font-arcade text-xl sm:text-2xl font-black uppercase tracking-wide text-rose-200 leading-none">
                          Avoid
                        </span>
                        {blockedNumbers.map((num) => (
                          <span
                            key={num}
                            className="inline-flex h-8 min-w-[2.25rem] items-center justify-center rounded-lg border border-rose-200 bg-rose-500 px-2 font-arcade text-xl font-black text-black tabular-nums leading-none shadow-md"
                          >
                            {num}
                          </span>
                        ))}
                      </div>
                      <p className="mt-1 text-[11px] font-semibold text-rose-100/80 leading-none">
                        Hit one &amp; that ml is subtracted from your glass
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 rounded-2xl border border-rose-400/60 bg-black/45 px-3.5 py-1.5 text-center tabular-nums">
                    <p className="font-arcade text-lg font-black text-rose-200 leading-none">
                      {eventProgress.dartsRemaining} {eventProgress.dartsRemaining === 1 ? 'dart' : 'darts'}
                    </p>
                    <p className="mt-0.5 text-[9px] font-black uppercase tracking-wider text-rose-300/85 leading-none">
                      {eventProgress.roundsRemaining === 2 ? '2 rds left' : 'Final rd'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-4 gap-12 w-full max-w-5xl px-10 pt-4">
                {[...Array(gameState.totalGlasses)].map((_, i) => {
                    const isCompleted = currentPlayer.completedGlasses > i;
                    const isActive = currentPlayer.completedGlasses === i;
                    const fillPercent = isCompleted ? 100 : isActive ? Math.min(100, (currentPlayer.currentGlassMl / targetMl) * 100) : 0;
                    const isNearFull = isActive && mlNeeded <= 100 && mlNeeded > 0;
                    return (
                        <div key={i} className="flex flex-col items-center">
                            <div
                              className={`relative w-full aspect-[1/2.5] ${
                                activeEvent ? 'max-h-[34vh]' : 'max-h-[42vh]'
                              } transition-all duration-700 flex flex-col justify-end ${
                                isCompleted ? 'scale-105' : isActive ? 'scale-110' : 'opacity-30 grayscale'
                              }`}
                            >
                                {/* Max Limit Rim Label */}
                                <div className={`absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap z-30 font-black uppercase tracking-[0.2em] ${isActive ? (isHappyHour ? 'text-[11px] text-emerald-300' : isAngryBartender ? 'text-[11px] text-rose-300' : 'text-[11px] text-amber-400') : isCompleted ? 'text-[10px] text-green-400' : 'text-[9px] text-white/50'}`}>
                                  MAX {targetMl}ML
                                </div>

                                {/* Max Limit Line at Top of Glass */}
                                <div className={`absolute top-0 left-0 right-0 z-30 border-t-2 border-dashed pointer-events-none ${isActive ? (isHappyHour ? 'border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.75)]' : isAngryBartender ? 'border-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.75)]' : 'border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.75)]') : isCompleted ? 'border-green-400/70' : 'border-white/25'}`} />

                                {/* Glass Shell */}
                                <div
                                  className={`absolute inset-0 border-x-4 border-b-8 rounded-b-[2.5rem] z-20 pointer-events-none shadow-inner overflow-hidden ${
                                    isActive
                                      ? isHappyHour
                                        ? 'border-emerald-400 shadow-[0_0_26px_rgba(16,185,129,0.35)]'
                                        : isAngryBartender
                                          ? 'border-rose-500/85 shadow-[0_0_26px_rgba(244,63,94,0.35)]'
                                          : isNearFull
                                            ? 'border-amber-400/80'
                                            : 'border-amber-500/45'
                                      : isCompleted
                                        ? 'border-green-500/50'
                                        : 'border-white/20'
                                  }`}
                                >
                                  {/* Measurement Ticks */}
                                  {isActive && tickMarks.map((ml) => {
                                    const bottomPct = (ml / targetMl) * 100;
                                    return (
                                      <div
                                        key={ml}
                                        className="absolute left-0 right-0 flex items-center justify-end pr-2 border-t border-white/15"
                                        style={{ bottom: `${bottomPct}%` }}
                                      >
                                        <span className="text-[9px] font-bold tabular-nums text-white/45 leading-none pt-0.5">
                                          {ml}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>

                                {/* Liquid Fill (clipped to glass shape) */}
                                <div className="absolute inset-0 rounded-b-[2.2rem] overflow-hidden z-10 pointer-events-none">
                                  <div
                                    className="absolute bottom-0 left-0 w-full transition-all duration-700 bg-gradient-to-t from-[#1a0b02] via-[#5c2c06] to-[#b45309]"
                                    style={{ height: `${fillPercent}%` }}
                                  >
                                    {fillPercent > 0 && !isCompleted && (
                                      <div className="absolute top-0 left-0 right-0 h-1.5 bg-amber-300/60" />
                                    )}
                                  </div>
                                </div>

                                {isCompleted && (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center z-30 gap-2">
                                    <div className="bg-green-500 text-black px-4 py-1 rounded-full font-black text-[10px] shadow-lg rotate-[-5deg]">CAPPED</div>
                                    <span className="text-xs font-black tabular-nums text-white/90 drop-shadow">{targetMl} / {targetMl} ML</span>
                                  </div>
                                )}

                                {isActive && (
                                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 text-center w-full px-2">
                                    {gameState.lastActionType === 'PENALTY' && (gameState.lastDartDeltaMl || 0) < 0 && (
                                      <p className="mb-1 inline-block rounded-full bg-rose-500 px-2.5 py-0.5 text-xs font-black uppercase text-white tabular-nums shadow-lg animate-bounce">
                                        {gameState.lastDartDeltaMl} ml
                                      </p>
                                    )}
                                    {(gameState.lastDartBonusMl || 0) > 0 && gameState.lastActionType === 'POUR' && (
                                      <p className="mb-1 inline-block rounded-full bg-emerald-400 px-2.5 py-0.5 text-xs font-black uppercase text-emerald-950 tabular-nums shadow-lg">
                                        +{gameState.lastDartBonusMl} ml bonus
                                      </p>
                                    )}
                                    <p className="text-5xl xl:text-6xl font-black italic tabular-nums text-white drop-shadow-[0_4px_10px_rgba(0,0,0,0.95)] leading-none">
                                      {currentPlayer.currentGlassMl}
                                    </p>
                                    <p className="text-[11px] uppercase text-amber-300 font-black tabular-nums tracking-wider mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                                      / {targetMl} ML
                                    </p>
                                    <div className="mt-2 inline-block bg-black/75 border border-amber-500/60 rounded-lg px-2.5 py-1">
                                      <p className="text-[10px] font-black uppercase tracking-wider text-amber-400 tabular-nums leading-tight">
                                        {mlNeeded} ML LEFT
                                      </p>
                                      <p className="text-[11px] font-black uppercase text-white tabular-nums leading-tight">
                                        {ptsNeededLabel} PTS{isHappyHour ? ' (+20)' : ''}
                                      </p>
                                    </div>
                                  </div>
                                )}

                                {!isActive && !isCompleted && (
                                  <div className="absolute inset-0 flex items-center justify-center z-30">
                                    <span className="text-xs font-black tabular-nums text-white/60">0 / {targetMl} ML</span>
                                  </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="min-h-14 mt-3 flex items-center justify-center">
                {gameState.lastActionType === 'PENALTY' && gameState.lastActionSummary ? (
                  <div className="bg-rose-600 text-white px-8 py-2.5 rounded-full font-black italic text-lg xl:text-xl shadow-2xl border-2 border-rose-300 uppercase tabular-nums">
                    {gameState.lastActionSummary}
                  </div>
                ) : assistTarget ? (
                  <div className="bg-white text-black px-8 py-2.5 rounded-full font-black italic text-xl xl:text-2xl shadow-2xl border-4 border-amber-500 uppercase flex items-center gap-3">
                    <span>{assistTarget}</span>
                    <span className="text-sm not-italic font-black text-amber-700 tabular-nums">
                      ({mlNeeded}ML{isHappyHour ? ' INCL. +20 BONUS' : ` / ${ptsNeededLabel} PTS LEFT`})
                    </span>
                  </div>
                ) : (
                  <div className="bg-black/75 border-2 border-amber-500/50 text-amber-100 px-8 py-2.5 rounded-full font-black uppercase tracking-wider text-sm xl:text-base shadow-xl tabular-nums">
                    AIM FOR <span className="text-amber-400">{mlNeeded} ML</span> ({ptsNeededLabel} PTS{isHappyHour ? ' +20ML BONUS' : ''}) &bull; OVER {targetMl} ML HALVES GLASS
                  </div>
                )}
            </div>
        </div>
      </div>

      {/* 3. CONSOLE */}
      {!gameState.isFinished && (
        <div className="w-full flex justify-center z-30">
          <ArcadeNumpad
            activeGooierName={currentPlayer.username}
            dartsThrownCount={gameState.dartsThrown.length}
            lastDarts={gameState.dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || Boolean(gameState.turnLocked) || gameState.dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={onThrow}
            onEndTurn={handleEndTurn}
            onToggle={setIsPadExpanded}
            color="#f59e0b"
          />
        </div>
      )}

      {/* WINNER MODAL */}
      {gameState.isFinished && (
          <div className="fixed inset-0 z-[1000] bg-black/95 flex items-center justify-center p-6 animate-in zoom-in">
              <div className="relative bg-[#0a0a1a] border-4 border-amber-500 p-10 rounded-[3rem] max-w-xl w-full text-center shadow-2xl">
                <h2 className="text-7xl font-black italic text-amber-500 uppercase mb-6 tracking-tighter">ELITE POUR</h2>
                <img src={gameState.players.find(p => p.id === gameState.winnerId)?.avatar_url} className="w-40 h-40 rounded-full border-4 border-amber-500 shadow-2xl mx-auto mb-4 object-cover bg-black" alt="" />
                <p className="text-4xl font-black text-white uppercase mb-8 italic">{gameState.players.find(p => p.id === gameState.winnerId)?.username} Wins</p>
                <div className="grid grid-cols-2 gap-4">
                  <button onClick={() => handleStartGame(selectedSquad.length > 0 ? selectedSquad : gameState.players)} className="bg-amber-500 text-black py-4 rounded-2xl font-black text-xl hover:bg-amber-400 transition shadow-lg uppercase italic cursor-pointer">Rematch</button>
                  <button onClick={() => router.push('/')} className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition shadow-lg uppercase italic cursor-pointer">Lobby</button>
                  <button onClick={handleChangePlayers} className="col-span-2 bg-slate-800/80 text-slate-200 border border-slate-600 py-3.5 rounded-2xl font-black text-sm hover:bg-slate-700 hover:text-white transition uppercase tracking-wider italic cursor-pointer">Rematch with Different Players</button>
                </div>
              </div>
          </div>
      )}

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
      {recordData && (
        <NewRecordModal
          show={true}
          type={recordData.type}
          value={recordData.value}
          playerName={recordData.name}
          onClose={() => setRecordData(null)}
        />
      )}
    </main>
  );
}