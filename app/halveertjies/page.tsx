'use client';

import React, { useState, useRef, useCallback } from 'react';
import { HalveertjiesEngine, type HalveertjiesPlayerInput, type HalveertjiesState } from '@/lib/engines/halveertjies';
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
import { GooierRoulette } from '@/components/GooierRoulette';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function HalveertjiesPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<HalveertjiesState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{ type: string; value: number; name: string } | null>(null);
  const [selectedSquad, setSelectedSquad] = useState<HalveertjiesPlayerInput[]>([]);
  const [history, setHistory] = useState<HalveertjiesState[]>([]);
  const gameStateRef = useRef<HalveertjiesState | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const router = useRouter();

  const syncGameState = useCallback((next: HalveertjiesState | null) => {
    gameStateRef.current = next;
    setGameState(next);
  }, []);

  const handleStartGame = async (selectedPlayers: HalveertjiesPlayerInput[]) => {
    setShowSquadSelect(false);
    setSelectedSquad(selectedPlayers);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    try {
      const cleaned = selectedPlayers.map(p => ({
        id: String(p.id),
        username: String(p.username),
        avatar_url: String(p.avatar_url),
      }));
      const playerIds = cleaned.map(p => p.id);
      const id = await ArcadeService.createMultiplayerMatch('ARCADE_HALVEERTJIES', playerIds);
      const initialState = HalveertjiesEngine.createInitialState(cleaned);
      matchIdRef.current = id;
      setMatchId(id);
      syncGameState(initialState);
      await ArcadeService.saveGameState(id, initialState);
    } catch (err) {
      console.error(err);
    }
  };

  const handleRouletteComplete = useCallback(async (winnerId: string) => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId) return;
    const nextState = HalveertjiesEngine.startMatch(current, winnerId);
    syncGameState(nextState);
    await ArcadeService.saveGameState(activeMatchId, nextState);
  }, [syncGameState]);

  const advanceTurn = async () => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId || current.phase !== 'PLAY' || current.isFinished) return;

    setHistory((prev) => [...prev.slice(-29), current]);
    const nextState = HalveertjiesEngine.endTurn(current);
    syncGameState(nextState);
    void ArcadeService.saveGameState(activeMatchId, nextState);

    if (nextState.phase === 'FINISHED' && nextState.winnerId) {
      const winner = nextState.players.find((p) => p.id === nextState.winnerId);
      await MatchService.finishMatch(activeMatchId, nextState.winnerId);
      const wasBroken = winner
        ? await StatsService.updateRecord(
            'ARCADE_HALVEERTJIES',
            'HIGHEST_SCORE',
            nextState.winnerId,
            winner.score,
            activeMatchId
          )
        : false;
      if (wasBroken && winner) {
        SoundService.play('record');
        setReactionUrl(GifService.getRandomGifUrl('RECORD'));
        setRecordData({ type: 'HIGHEST_SCORE', value: winner.score, name: winner.username });
      } else {
        SoundService.play('win');
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
      }
    }
  };

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(() => {
    void advanceTurn();
  });

  const handleUndo = () => {
    const activeMatchId = matchIdRef.current;
    if (history.length === 0 || !activeMatchId) return;
    cancelTurnHold();
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    syncGameState(prevSnap);
    setReactionUrl(null);
    setRecordData(null);
    void ArcadeService.saveGameState(activeMatchId, prevSnap);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    matchIdRef.current = null;
    setMatchId(null);
    syncGameState(null);
    setShowSquadSelect(true);
  };

  const handleEndTurn = () => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId || current.phase !== 'PLAY' || current.isFinished) return;
    advanceImmediately();
  };

  const handleHit = async (score: number, multiplier: number, label: string) => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (
      !current ||
      !activeMatchId ||
      current.phase !== 'PLAY' ||
      current.isFinished ||
      isHoldingRef.current ||
      current.turnResolved ||
      current.dartsThrown.length >= 3
    ) {
      return;
    }

    setHistory((prev) => [...prev.slice(-29), current]);

    const currentPlayerIdx = current.currentTurnIndex;
    const oldScore = current.players[currentPlayerIdx].score;
    const currentTarget = current.targets[current.roundIndex];

    const nextState = HalveertjiesEngine.handleThrow(current, { score, multiplier, raw: label });
    syncGameState(nextState);

    if (nextState.turnResolved) {
      const updatedPlayer = nextState.players[currentPlayerIdx];
      if (updatedPlayer.score < oldScore) {
        SoundService.play('bust');
        setReactionUrl(GifService.getRandomGifUrl('BUST'));
      } else if (currentTarget && ['TARGET_SCORE', 'ANY_TRIPLE', 'ANY_DOUBLE', 'BULL'].includes(String(currentTarget.type))) {
        SoundService.play('180');
        setReactionUrl(GifService.getRandomGifUrl('BOOM'));
      }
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
        !current.turnResolved &&
        current.dartsThrown.length < 3
      ) {
        void handleHit(dart.score, dart.multiplier, dart.raw);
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
      <SquadSelect gameName="Halveertjies" onStart={handleStartGame} onCancel={() => router.push('/')} />
      <div className="fixed bottom-10 right-10 z-[1000]">
        <GameInfo title="Halveertjies" color="#facc15" rules={["Roulette decides who starts.","Hit targets to score.","Round 3 needs EXACT sum.","Miss all 3? Score halved."]} />
      </div>
    </div>
  );

  if (!gameState) return null;

  if (gameState.phase === 'ROULETTE') {
    return <GooierRoulette players={gameState.players} onComplete={handleRouletteComplete} />;
  }

  const currentPlayer = gameState.players[gameState.currentTurnIndex] ?? gameState.players[0];
  const currentTarget =
    gameState.targets[gameState.roundIndex] ?? gameState.targets[gameState.targets.length - 1];
  const currentVisitSum = gameState.dartsThrown.reduce((s, d) => s + (d.score * d.multiplier), 0);
  const remainingForExact = (currentTarget.type === 'TARGET_SCORE' && currentTarget.value)
    ? currentTarget.value - currentVisitSum
    : null;
  const pendingTargetPoints = gameState.turnResolved
    ? 0
    : currentTarget.type === 'TARGET_SCORE'
    ? (remainingForExact === 0 ? currentVisitSum : 0)
    : gameState.dartsThrown.reduce(
        (sum, d) => (HalveertjiesEngine.validateHit(currentTarget, d) ? sum + d.score * d.multiplier : sum),
        0
      );

  const standings = [...gameState.players].sort((a, b) => b.score - a.score);
  const winner = gameState.players.find((p) => p.id === gameState.winnerId) ?? standings[0];

  const isSolo = gameState.players.length === 1;
  const isVersus = gameState.players.length === 2;
  const gridCols = isSolo || isVersus
    ? 'grid-cols-[1fr_180px_1fr] md:grid-cols-[1fr_230px_1fr]'
    : 'grid-cols-[1fr_1fr_170px_1fr_1fr] md:grid-cols-[1fr_1fr_210px_1fr_1fr]';

  // Zoomed 4-row sliding window centered near the active round
  const WINDOW_SIZE = 4;
  const totalRounds = gameState.targets.length;
  const windowStart = Math.max(
    0,
    Math.min(gameState.roundIndex - 1, Math.max(0, totalRounds - WINDOW_SIZE))
  );
  const windowEnd = Math.min(totalRounds, windowStart + WINDOW_SIZE);
  const visibleRows = gameState.targets
    .map((target, rowIdx) => ({ target, rowIdx }))
    .slice(windowStart, windowEnd);
  const hiddenAbove = windowStart;
  const hiddenBelow = Math.max(0, totalRounds - windowEnd);

  const leftPlayers = isSolo || isVersus ? gameState.players.slice(0, 1) : gameState.players.slice(0, 2);
  const rightPlayers = isSolo ? [] : isVersus ? gameState.players.slice(1, 2) : gameState.players.slice(2, 4);

  const renderSidePlayerCard = (player: typeof gameState.players[0], compactCard: boolean) => {
    const pIdx = gameState.players.findIndex((p) => p.id === player.id);
    const isActive = pIdx === gameState.currentTurnIndex && gameState.phase === 'PLAY' && !gameState.isFinished;
    const completedEntries = Object.entries(player.roundResults ?? {});
    const lastEntry = completedEntries.length > 0
      ? completedEntries.sort((a, b) => Number(b[0]) - Number(a[0]))[0][1]
      : null;

    return (
      <div
        key={player.id}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 text-center transition-all duration-200 ${
          compactCard ? 'p-3 xl:p-4 gap-1.5' : 'p-5 xl:p-6 gap-3 h-full'
        } ${
          isActive
            ? 'border-yellow-400 bg-yellow-950/35 shadow-[0_0_28px_rgba(250,204,21,0.28)]'
            : 'border-slate-800 bg-black/70'
        }`}
      >
        <div className="flex items-center gap-3 w-full justify-center">
          <img
            src={player.avatar_url}
            className={`rounded-xl border-[3px] object-cover object-top bg-black shrink-0 ${
              compactCard ? 'w-12 h-12 xl:w-14 xl:h-14' : 'w-16 h-16 xl:w-20 xl:h-20'
            } ${isActive ? 'border-yellow-400' : 'border-white/30 opacity-80'}`}
            alt={player.username}
          />
          {compactCard && (
            <div className="min-w-0 text-left flex-1">
              <p className={`truncate font-arcade font-black italic uppercase tracking-wide text-lg xl:text-2xl leading-none ${isActive ? 'text-yellow-300' : 'text-slate-300'}`}>
                {player.username}
              </p>
              <p className={`mt-1 text-[10px] font-bold uppercase tracking-[0.18em] ${isActive ? 'text-yellow-400' : 'text-slate-500'}`}>
                {isActive ? 'At the board' : 'Waiting'}
              </p>
            </div>
          )}
        </div>

        {!compactCard && (
          <div>
            <p className={`font-arcade font-black italic uppercase tracking-wide text-2xl xl:text-3xl leading-none truncate max-w-[200px] ${isActive ? 'text-yellow-300' : 'text-slate-300'}`}>
              {player.username}
            </p>
            <p className={`mt-1 text-[11px] font-bold uppercase tracking-[0.2em] ${isActive ? 'text-yellow-400' : 'text-slate-500'}`}>
              {isActive ? 'At the board' : 'Waiting'}
            </p>
          </div>
        )}

        <p
          className={`font-arcade font-black tabular-nums leading-none ${
            compactCard ? 'text-5xl xl:text-6xl' : 'text-7xl xl:text-8xl'
          } ${isActive ? 'text-white' : 'text-slate-200'}`}
        >
          {player.score}
        </p>

        <p className="text-[11px] font-bold uppercase tracking-[0.18em] tabular-nums">
          {lastEntry ? (
            lastEntry.halved ? (
              <span className="text-red-400">Last: ÷2 Halved</span>
            ) : (
              <span className="text-emerald-400">Last: +{lastEntry.delta}</span>
            )
          ) : (
            <span className="text-slate-600">No rounds yet</span>
          )}
        </p>
      </div>
    );
  };

  const renderScoreCell = (player: typeof gameState.players[0] | undefined, rowIdx: number, target: typeof gameState.targets[0]) => {
    if (!player) return <div />;
    const pIdx = gameState.players.findIndex((p) => p.id === player.id);
    const isActiveRow = !gameState.isFinished && rowIdx === gameState.roundIndex;
    const isActiveCell = isActiveRow && pIdx === gameState.currentTurnIndex && gameState.phase === 'PLAY';
    const result = player.roundResults?.[rowIdx];

    if (result) {
      if (result.halved) {
        return (
          <div className="flex flex-col items-center justify-center px-2 tabular-nums leading-none">
            <span className="font-arcade text-3xl md:text-4xl font-black text-red-400 uppercase">÷2</span>
            {!isSolo && <span className="mt-1 text-xs md:text-sm font-bold text-slate-400">{result.total}</span>}
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center justify-center px-2 tabular-nums leading-none">
          <span className="font-arcade text-3xl md:text-4xl font-black text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
            +{result.delta}
          </span>
          {!isSolo && <span className="mt-1 text-xs md:text-sm font-bold text-slate-400">{result.total}</span>}
        </div>
      );
    }

    if (isActiveCell) {
      if (target.type === 'TARGET_SCORE' && remainingForExact !== null && !gameState.turnResolved) {
        return (
          <div className="flex items-center justify-center px-2 tabular-nums text-center">
            {remainingForExact === 0 ? (
              <span className="font-arcade text-2xl md:text-4xl font-black uppercase text-emerald-300 animate-pulse">
                EXACT +{currentVisitSum}
              </span>
            ) : remainingForExact > 0 ? (
              <span className="font-arcade text-2xl md:text-4xl font-black uppercase text-cyan-300">
                NEED {remainingForExact}
              </span>
            ) : (
              <span className="font-arcade text-2xl md:text-4xl font-black uppercase text-red-400">
                OVER +{Math.abs(remainingForExact)}
              </span>
            )}
          </div>
        );
      }
      if (gameState.dartsThrown.length > 0 && pendingTargetPoints > 0) {
        return (
          <div className="flex items-center justify-center px-2 tabular-nums">
            <span className="font-arcade text-3xl md:text-5xl font-black text-emerald-300 animate-pulse">
              +{pendingTargetPoints}
            </span>
          </div>
        );
      }
      return (
        <div className="flex items-center justify-center px-2">
          <span className="font-arcade text-lg md:text-xl font-black uppercase tracking-wider text-yellow-400">
            Throwing
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center px-2">
        <span className={`text-2xl font-black ${isActiveRow ? 'text-slate-600' : 'text-slate-800'}`}>–</span>
      </div>
    );
  };

  const renderSoloTotalCell = (rowIdx: number) => {
    const result = gameState.players[0]?.roundResults?.[rowIdx];
    const isActiveRow = !gameState.isFinished && rowIdx === gameState.roundIndex;
    if (result) {
      return (
        <div className="flex items-center justify-center px-2 tabular-nums">
          <span className={`font-arcade text-3xl md:text-4xl font-black ${result.halved ? 'text-red-400' : 'text-white'}`}>
            {result.total}
          </span>
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center px-2">
        <span className={`text-2xl font-black ${isActiveRow ? 'text-slate-600' : 'text-slate-800'}`}>–</span>
      </div>
    );
  };

  const soloStats = gameState.players[0];
  const soloCompleted = Object.values(soloStats?.roundResults ?? {});
  const soloBestHit = soloCompleted.reduce((best, r) => (r.hit && r.delta > best ? r.delta : best), 0);
  const soloHalvedCount = soloCompleted.filter((r) => r.halved).length;

  return (
    <main className="h-screen w-full grid grid-rows-[56px_1fr_min-content] bg-[#020205] text-white overflow-hidden relative">

      <div className="w-full flex justify-between items-center px-4 md:px-8 py-2 bg-black/40 border-b border-white/5 z-20 gap-4">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-5 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition shadow-lg shrink-0">
          LOBBY
        </Link>
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-arcade text-2xl md:text-3xl font-black italic text-yellow-500 uppercase tracking-wide truncate leading-none">
            Halveertjies
          </h1>
          {!gameState.isFinished && (
            <span className="text-xs font-bold text-yellow-300/90 uppercase tracking-[0.2em] shrink-0 tabular-nums">
              · Round {gameState.roundIndex + 1} / {totalRounds}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <AutodartsStatusBadge />
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center p-3 md:p-5 gap-3 overflow-hidden h-full min-h-0">
        {/* Visit Darts + Exact Target Callout */}
        <div className="flex flex-wrap items-center justify-center gap-3 shrink-0 w-full max-w-[1440px]">
          <VisitDartsBar
            darts={gameState.dartsThrown}
            showTotal={true}
            canUndo={history.length > 0}
            onUndoLast={handleUndo}
            awaitingTakeout={isHoldingTurn || Boolean(gameState.turnResolved) || gameState.dartsThrown.length >= 3}
            onNextTurn={handleEndTurn}
            compact
          />
          {!gameState.isFinished && currentTarget.type === 'TARGET_SCORE' && remainingForExact !== null && (
            <div
              className={`flex items-center gap-3 px-5 py-1.5 rounded-2xl border-2 shadow-xl tabular-nums shrink-0 ${
                remainingForExact === 0
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_25px_rgba(52,211,153,0.35)] animate-pulse'
                  : remainingForExact > 0
                  ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-[0_0_25px_rgba(34,211,238,0.35)]'
                  : 'bg-red-600/20 border-red-500 text-red-300 shadow-[0_0_25px_rgba(239,68,68,0.35)]'
              }`}
            >
              <span className="text-[11px] font-black uppercase tracking-[0.25em] opacity-90">
                {remainingForExact === 0 ? 'Exact Hit' : remainingForExact > 0 ? 'Still Needs' : 'Over By'}
              </span>
              <span className="font-arcade text-4xl font-black italic leading-none">
                {remainingForExact === 0 ? currentVisitSum : Math.abs(remainingForExact)}
              </span>
            </div>
          )}
        </div>

        {/* 3-Column Stage: Left Score Panel | Zoomed 4-Line Board | Right Score Panel */}
        <div className="flex-1 min-h-0 w-full max-w-[1480px] grid grid-cols-1 lg:grid-cols-[230px_1fr_230px] xl:grid-cols-[270px_1fr_270px] gap-3 xl:gap-5 items-stretch">
          {/* Mobile compact score strip */}
          <div className="grid grid-cols-2 gap-2 lg:hidden shrink-0">
            {gameState.players.map((p) => renderSidePlayerCard(p, true))}
          </div>

          {/* Desktop Left Side Panel */}
          <aside className="hidden lg:flex flex-col gap-3 justify-center min-h-0">
            {leftPlayers.map((p) => renderSidePlayerCard(p, leftPlayers.length > 1))}
          </aside>

          {/* Zoomed 4-Row Center Board */}
          <div className="min-h-0 w-full bg-black/65 rounded-[1.75rem] border-4 border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            {/* Compact column labels (no tiny avatars!) */}
            <div className={`bg-[#111] grid items-center text-center py-2.5 border-b-2 border-yellow-500 shrink-0 ${gridCols}`}>
              {isSolo ? (
                <>
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">Result</p>
                  <p className="font-arcade text-lg font-black italic text-yellow-400 tracking-[0.22em] uppercase border-x border-white/10">
                    Target
                  </p>
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">Total</p>
                </>
              ) : isVersus ? (
                <>
                  <p className={`truncate px-2 font-arcade text-lg font-black italic uppercase tracking-wider ${gameState.currentTurnIndex === 0 ? 'text-yellow-400' : 'text-slate-400'}`}>
                    {gameState.players[0]?.username}
                  </p>
                  <p className="font-arcade text-lg font-black italic text-yellow-400 tracking-[0.22em] uppercase border-x border-white/10">
                    Target
                  </p>
                  <p className={`truncate px-2 font-arcade text-lg font-black italic uppercase tracking-wider ${gameState.currentTurnIndex === 1 ? 'text-yellow-400' : 'text-slate-400'}`}>
                    {gameState.players[1]?.username}
                  </p>
                </>
              ) : (
                <>
                  {[0, 1].map((i) => (
                    <p
                      key={i}
                      className={`truncate px-1 font-arcade text-base font-black italic uppercase tracking-wide ${
                        gameState.currentTurnIndex === i ? 'text-yellow-400' : 'text-slate-400'
                      }`}
                    >
                      {gameState.players[i]?.username ?? '—'}
                    </p>
                  ))}
                  <p className="font-arcade text-lg font-black italic text-yellow-400 tracking-[0.22em] uppercase border-x border-white/10">
                    Target
                  </p>
                  {[2, 3].map((i) => (
                    <p
                      key={i}
                      className={`truncate px-1 font-arcade text-base font-black italic uppercase tracking-wide ${
                        gameState.currentTurnIndex === i ? 'text-yellow-400' : 'text-slate-400'
                      }`}
                    >
                      {gameState.players[i]?.username ?? '—'}
                    </p>
                  ))}
                </>
              )}
            </div>

            {/* Subtle above-window cue */}
            {hiddenAbove > 0 && (
              <div className="bg-zinc-950/75 py-1 text-center text-[10px] font-bold uppercase tracking-[0.24em] text-slate-500 border-b border-white/5 shrink-0 tabular-nums">
                ↑ {hiddenAbove} previous {hiddenAbove === 1 ? 'round' : 'rounds'}
              </div>
            )}

            {/* 4 Massive Zoomed Rows */}
            <div className="flex-1 min-h-0 flex flex-col divide-y divide-white/10">
              {visibleRows.map(({ target, rowIdx }) => {
                const isActiveRow = !gameState.isFinished && rowIdx === gameState.roundIndex;
                const isPastRow = gameState.isFinished || rowIdx < gameState.roundIndex;
                const displayLabel = target.type === 'ANY_TRIPLE'
                  ? 'TRIPLE'
                  : target.type === 'ANY_DOUBLE'
                  ? 'DOUBLE'
                  : target.type === 'BULL'
                  ? 'BULL'
                  : target.type === 'TARGET_SCORE'
                  ? String(target.value ?? target.label.replace(/^EXACT\s+/i, ''))
                  : target.label;

                const targetCell = (
                  <div
                    className={`h-full flex flex-col items-center justify-center font-arcade font-black italic text-center border-x border-white/10 px-2 transition-all leading-none ${
                      isActiveRow
                        ? 'bg-yellow-400 text-black text-4xl sm:text-5xl md:text-6xl shadow-[0_0_26px_rgba(250,204,21,0.4)]'
                        : isPastRow
                        ? 'bg-black/60 text-yellow-400/55 text-2xl sm:text-3xl'
                        : 'bg-black/45 text-yellow-400/85 text-2xl sm:text-3xl md:text-4xl'
                    }`}
                  >
                    <span className={`text-[10px] not-italic font-sans font-black uppercase tracking-[0.2em] mb-1 ${isActiveRow ? 'text-black/70' : 'text-slate-500'}`}>
                      {target.type === 'TARGET_SCORE' ? `R${rowIdx + 1} · EXACT` : `R${rowIdx + 1}`}
                    </span>
                    <span className="truncate max-w-full">{displayLabel}</span>
                  </div>
                );

                return (
                  <div
                    key={`${target.label}-${rowIdx}`}
                    className={`grid flex-1 min-h-[78px] items-center transition-colors ${gridCols} ${
                      isActiveRow
                        ? 'bg-yellow-500/12'
                        : isPastRow
                        ? 'opacity-70'
                        : 'opacity-55'
                    }`}
                  >
                    {isSolo ? (
                      <>
                        {renderScoreCell(gameState.players[0], rowIdx, target)}
                        {targetCell}
                        {renderSoloTotalCell(rowIdx)}
                      </>
                    ) : isVersus ? (
                      <>
                        {renderScoreCell(gameState.players[0], rowIdx, target)}
                        {targetCell}
                        {renderScoreCell(gameState.players[1], rowIdx, target)}
                      </>
                    ) : (
                      <>
                        {renderScoreCell(gameState.players[0], rowIdx, target)}
                        {renderScoreCell(gameState.players[1], rowIdx, target)}
                        {targetCell}
                        {renderScoreCell(gameState.players[2], rowIdx, target)}
                        {renderScoreCell(gameState.players[3], rowIdx, target)}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Subtle below-window cue */}
            {hiddenBelow > 0 && (
              <div className="bg-zinc-950/75 py-1 text-center text-[10px] font-bold uppercase tracking-[0.24em] text-slate-500 border-t border-white/5 shrink-0 tabular-nums">
                ↓ {hiddenBelow} more {hiddenBelow === 1 ? 'round' : 'rounds'}
              </div>
            )}
          </div>

          {/* Desktop Right Side Panel */}
          <aside className="hidden lg:flex flex-col gap-3 justify-center min-h-0">
            {isSolo ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-slate-800 bg-black/70 p-6 text-center gap-5 h-full">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">
                    Progress
                  </p>
                  <p className="mt-1 font-arcade text-5xl xl:text-6xl font-black tabular-nums text-yellow-400 leading-none">
                    {gameState.roundIndex + 1}/{totalRounds}
                  </p>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-yellow-400 transition-all duration-300"
                    style={{ width: `${Math.round(((gameState.roundIndex + 1) / totalRounds) * 100)}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 w-full pt-2 border-t border-white/10">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Best</p>
                    <p className="font-arcade text-3xl font-black tabular-nums text-emerald-400">
                      +{soloBestHit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Halved</p>
                    <p className="font-arcade text-3xl font-black tabular-nums text-red-400">
                      {soloHalvedCount}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              rightPlayers.map((p) => renderSidePlayerCard(p, rightPlayers.length > 1))
            )}
          </aside>
        </div>
      </div>

      {!gameState.isFinished && (
        <div className="w-full flex justify-center z-30 shrink-0">
          <ArcadeNumpad 
            activeGooierName={currentPlayer.username}
            dartsThrownCount={gameState.dartsThrown.length}
            lastDarts={gameState.dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || Boolean(gameState.turnResolved) || gameState.dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={handleHit}
            onEndTurn={handleEndTurn}
            color="#facc15"
          />
        </div>
      )}

      {gameState.isFinished && winner && (
        <div className="fixed inset-0 z-[1000] bg-black/95 flex items-center justify-center p-6 animate-in zoom-in">
          <div className="relative bg-[#0a0a1a] border-4 border-yellow-500 p-10 rounded-[3rem] max-w-2xl w-full text-center shadow-2xl">
            <p className="text-xs font-black text-yellow-400 uppercase tracking-[0.4em] mb-2">Halveertjies Complete</p>
            <h2 className="text-6xl md:text-7xl font-black italic text-yellow-500 uppercase mb-6 tracking-tighter">WINNER!</h2>
            <img
              src={winner.avatar_url}
              className="w-32 h-32 rounded-full border-4 border-yellow-400 mx-auto mb-4 object-cover bg-black shadow-2xl"
              alt={winner.username}
            />
            <p className="text-4xl font-black text-white uppercase italic mb-2">{winner.username}</p>
            <p className="text-5xl font-black text-yellow-400 tabular-nums mb-6">{winner.score} PTS</p>

            {standings.length > 1 && (
              <div className="bg-black/50 border border-white/10 rounded-2xl p-4 mb-8 space-y-2 text-left">
                {standings.map((p, idx) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/5">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-black text-yellow-500 w-5">#{idx + 1}</span>
                      <img src={p.avatar_url} className="w-8 h-8 rounded-full object-cover bg-black" alt="" />
                      <span className="font-black uppercase text-sm">{p.username}</span>
                    </div>
                    <span className="font-black text-lg tabular-nums text-yellow-300">{p.score}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <button
                onClick={() => handleStartGame(selectedSquad.length > 0 ? selectedSquad : gameState.players)}
                className="bg-yellow-500 text-black py-4 rounded-2xl font-black text-xl hover:bg-yellow-400 transition uppercase italic cursor-pointer"
              >
                REMATCH
              </button>
              <button
                onClick={() => router.push('/')}
                className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition uppercase italic cursor-pointer"
              >
                LOBBY
              </button>
              <button
                onClick={handleChangePlayers}
                className="col-span-2 bg-slate-800/80 text-slate-200 border border-slate-600 py-3.5 rounded-2xl font-black text-sm hover:bg-slate-700 hover:text-white transition uppercase tracking-wider italic cursor-pointer"
              >
                Rematch with Different Players
              </button>
            </div>
          </div>
        </div>
      )}

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
      <NewRecordModal
        show={!!recordData}
        type={recordData?.type || 'HIGHEST_SCORE'}
        value={recordData?.value || 0}
        playerName={recordData?.name || ''}
        onClose={() => setRecordData(null)}
      />
    </main>
  );
}
