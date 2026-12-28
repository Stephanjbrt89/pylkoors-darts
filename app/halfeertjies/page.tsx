'use client';

import React, { useState, useRef, useCallback } from 'react';
import { HalfeertjiesEngine, type HalfeertjiesPlayerInput, type HalfeertjiesState } from '@/lib/engines/halfeertjies';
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

export default function HalfeertjiesPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<HalfeertjiesState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{ type: string; value: number; name: string } | null>(null);
  const [selectedSquad, setSelectedSquad] = useState<HalfeertjiesPlayerInput[]>([]);
  const [history, setHistory] = useState<HalfeertjiesState[]>([]);
  const gameStateRef = useRef<HalfeertjiesState | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const router = useRouter();

  const syncGameState = useCallback((next: HalfeertjiesState | null) => {
    gameStateRef.current = next;
    setGameState(next);
  }, []);

  const handleStartGame = async (selectedPlayers: HalfeertjiesPlayerInput[]) => {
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
      const id = await ArcadeService.createMultiplayerMatch('ARCADE_HALFEERTJIES', playerIds);
      const initialState = HalfeertjiesEngine.createInitialState(cleaned);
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
    const nextState = HalfeertjiesEngine.startMatch(current, winnerId);
    syncGameState(nextState);
    await ArcadeService.saveGameState(activeMatchId, nextState);
  }, [syncGameState]);

  const advanceTurn = async () => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || !activeMatchId || current.phase !== 'PLAY' || current.isFinished) return;

    setHistory((prev) => [...prev.slice(-29), current]);
    const nextState = HalfeertjiesEngine.endTurn(current);
    syncGameState(nextState);
    void ArcadeService.saveGameState(activeMatchId, nextState);

    if (nextState.phase === 'FINISHED' && nextState.winnerId) {
      const winner = nextState.players.find((p) => p.id === nextState.winnerId);
      await MatchService.finishMatch(activeMatchId, nextState.winnerId);
      const wasBroken = winner
        ? await StatsService.updateRecord(
            'ARCADE_HALFEERTJIES',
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

    const nextState = HalfeertjiesEngine.handleThrow(current, { score, multiplier, raw: label });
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
  });

  if (showSquadSelect) return (
    <div className="relative min-h-screen bg-black">
      <SquadSelect gameName="Halfeertjies" onStart={handleStartGame} onCancel={() => router.push('/')} />
      <div className="fixed bottom-10 right-10 z-[1000]">
        <GameInfo title="Halfeertjies" color="#facc15" rules={["Roulette decides who starts.","Hit targets to score.","Round 3 needs EXACT sum.","Miss all 3? Score halved."]} />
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
        (sum, d) => (HalfeertjiesEngine.validateHit(currentTarget, d) ? sum + d.score * d.multiplier : sum),
        0
      );

  const standings = [...gameState.players].sort((a, b) => b.score - a.score);
  const winner = gameState.players.find((p) => p.id === gameState.winnerId) ?? standings[0];

  const isSolo = gameState.players.length === 1;
  const isVersus = gameState.players.length === 2;
  const gridCols = isSolo || isVersus
    ? 'grid-cols-[1fr_140px_1fr]'
    : 'grid-cols-[1fr_1fr_140px_1fr_1fr]';

  const renderPlayerHeader = (player: typeof gameState.players[0] | undefined) => {
    if (!player) return <div />;
    const pIdx = gameState.players.findIndex((p) => p.id === player.id);
    const isActive = pIdx === gameState.currentTurnIndex && gameState.phase === 'PLAY' && !gameState.isFinished;
    return (
      <div className="flex flex-col items-center justify-center px-2 py-1 min-w-0">
        <div className="flex items-center gap-2">
          <img
            src={player.avatar_url}
            className={`w-9 h-9 md:w-11 md:h-11 rounded-full border-2 object-cover bg-black transition-all ${
              isActive
                ? 'border-yellow-500 shadow-[0_0_15px_rgba(250,204,21,0.65)] scale-105'
                : 'border-white/20 opacity-70'
            }`}
            alt={player.username}
          />
          <div className="text-left min-w-0">
            <p className={`text-[10px] font-black uppercase leading-none truncate ${isActive ? 'text-yellow-400' : 'text-slate-400'}`}>
              {player.username}
            </p>
            <p className={`text-xl md:text-2xl font-black tabular-nums leading-tight ${isActive ? 'text-white' : 'text-slate-300'}`}>
              {player.score}
            </p>
          </div>
        </div>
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
          <div className="flex items-center justify-center gap-2 px-2 tabular-nums">
            <span className="text-sm md:text-base font-black text-red-400 uppercase">÷2</span>
            {!isSolo && <span className="text-xs md:text-sm font-bold text-slate-400">{result.total}</span>}
          </div>
        );
      }
      return (
        <div className="flex items-center justify-center gap-2 px-2 tabular-nums">
          <span className="text-sm md:text-lg font-black text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.4)]">
            +{result.delta}
          </span>
          {!isSolo && <span className="text-xs md:text-sm font-bold text-slate-400">{result.total}</span>}
        </div>
      );
    }

    if (isActiveCell) {
      if (target.type === 'TARGET_SCORE' && remainingForExact !== null && !gameState.turnResolved) {
        return (
          <div className="flex items-center justify-center gap-2 px-2 tabular-nums">
            {remainingForExact === 0 ? (
              <span className="text-base md:text-xl font-black uppercase text-emerald-300 animate-pulse">
                EXACT +{currentVisitSum}
              </span>
            ) : remainingForExact > 0 ? (
              <span className="text-base md:text-xl font-black uppercase text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.6)]">
                NEED {remainingForExact}
              </span>
            ) : (
              <span className="text-base md:text-xl font-black uppercase text-red-400">
                OVER +{Math.abs(remainingForExact)}
              </span>
            )}
          </div>
        );
      }
      if (gameState.dartsThrown.length > 0 && pendingTargetPoints > 0) {
        return (
          <div className="flex items-center justify-center px-2 tabular-nums">
            <span className="text-sm md:text-base font-black text-emerald-300 animate-pulse">
              +{pendingTargetPoints}
            </span>
          </div>
        );
      }
      return (
        <div className="flex items-center justify-center px-2">
          <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 animate-pulse shadow-[0_0_10px_#facc15]" />
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center px-2">
        <span className={`text-lg font-black ${isActiveRow ? 'text-slate-600' : 'text-slate-800'}`}>•</span>
      </div>
    );
  };

  const renderSoloTotalCell = (rowIdx: number) => {
    const result = gameState.players[0]?.roundResults?.[rowIdx];
    const isActiveRow = !gameState.isFinished && rowIdx === gameState.roundIndex;
    if (result) {
      return (
        <div className="flex items-center justify-center px-2 tabular-nums">
          <span className={`text-sm md:text-lg font-black ${result.halved ? 'text-red-400' : 'text-white'}`}>
            {result.total}
          </span>
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center px-2">
        <span className={`text-lg font-black ${isActiveRow ? 'text-slate-600' : 'text-slate-800'}`}>•</span>
      </div>
    );
  };

  return (
    <main className="h-screen w-full grid grid-rows-[60px_1fr_min-content] bg-[#020205] text-white overflow-hidden relative">
      
      <div className="w-full flex justify-between items-center px-6 md:px-10 py-2 bg-black/40 border-b border-white/5 z-20 gap-4">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-5 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition shadow-lg shrink-0">
          LOBBY
        </Link>
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg md:text-xl font-black italic text-yellow-500 uppercase truncate">Halfeertjies</h1>
          {!gameState.isFinished && (
            <span className="bg-yellow-500/15 border border-yellow-500/40 px-3 py-0.5 rounded-full text-[10px] font-black text-yellow-300 uppercase tracking-wider shrink-0">
              {currentTarget.type === 'TARGET_SCORE' && remainingForExact !== null
                ? `${currentTarget.label} · NEED ${remainingForExact}`
                : `ROUND ${gameState.roundIndex + 1}/${gameState.targets.length}`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <AutodartsStatusBadge />
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center p-2 gap-2 overflow-hidden h-full min-h-0">
        <div className="flex flex-wrap items-center justify-center gap-3 shrink-0 w-full max-w-[1300px]">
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
              <span className="text-3xl md:text-4xl font-black italic leading-none">
                {remainingForExact === 0 ? currentVisitSum : Math.abs(remainingForExact)}
              </span>
            </div>
          )}
        </div>

        <div
          className={`flex-1 min-h-0 w-full bg-black/60 rounded-[2rem] border-4 border-slate-800 shadow-2xl flex flex-col overflow-hidden ${
            isSolo ? 'max-w-xl' : isVersus ? 'max-w-[1100px]' : 'max-w-[1300px]'
          }`}
        >
          <div className={`bg-[#111] grid items-center text-center py-1.5 border-b-2 border-yellow-500 shrink-0 ${gridCols}`}>
            {isSolo ? (
              <>
                {renderPlayerHeader(gameState.players[0])}
                <div className="font-black italic text-yellow-500 text-sm md:text-lg tracking-[0.2em] uppercase border-x border-white/10 py-1">
                  Target
                </div>
                <div className="flex flex-col items-center justify-center px-2 py-1">
                  <p className="text-[10px] font-black uppercase text-slate-400 leading-none">Total</p>
                  <p className="text-xl md:text-2xl font-black tabular-nums text-yellow-400 leading-tight">
                    {gameState.players[0].score}
                  </p>
                </div>
              </>
            ) : isVersus ? (
              <>
                {renderPlayerHeader(gameState.players[0])}
                <div className="font-black italic text-yellow-500 text-sm md:text-lg tracking-[0.2em] uppercase border-x border-white/10 py-1">
                  Target
                </div>
                {renderPlayerHeader(gameState.players[1])}
              </>
            ) : (
              <>
                {renderPlayerHeader(gameState.players[0])}
                {renderPlayerHeader(gameState.players[1])}
                <div className="font-black italic text-yellow-500 text-sm md:text-lg tracking-[0.2em] uppercase border-x border-white/10 py-1">
                  Target
                </div>
                {renderPlayerHeader(gameState.players[2])}
                {renderPlayerHeader(gameState.players[3])}
              </>
            )}
          </div>

          <div className="flex-1 min-h-0 flex flex-col divide-y divide-white/5">
            {gameState.targets.map((target, rowIdx) => {
              const isActiveRow = !gameState.isFinished && rowIdx === gameState.roundIndex;
              const isPastRow = gameState.isFinished || rowIdx < gameState.roundIndex;
              const displayLabel = target.type === 'ANY_TRIPLE'
                ? 'TRIPLE'
                : target.type === 'ANY_DOUBLE'
                ? 'DOUBLE'
                : target.type === 'BULL'
                ? 'BULL'
                : target.label;

              return (
                <div
                  key={`${target.label}-${rowIdx}`}
                  className={`grid flex-1 min-h-0 items-center transition-colors ${gridCols} ${
                    isActiveRow
                      ? 'bg-yellow-500/10'
                      : isPastRow
                      ? 'opacity-75'
                      : 'opacity-45'
                  }`}
                >
                  {isSolo ? (
                    <>
                      {renderScoreCell(gameState.players[0], rowIdx, target)}
                      <div
                        className={`h-full flex items-center justify-center font-black italic text-center border-x border-white/10 px-2 truncate transition-all ${
                          isActiveRow
                            ? 'bg-yellow-500 text-black text-base md:text-xl shadow-[0_0_20px_rgba(250,204,21,0.35)]'
                            : isPastRow
                            ? 'bg-black/50 text-yellow-400/60 text-xs md:text-sm'
                            : 'bg-black/40 text-yellow-400 text-sm md:text-base'
                        }`}
                      >
                        {displayLabel}
                      </div>
                      {renderSoloTotalCell(rowIdx)}
                    </>
                  ) : isVersus ? (
                    <>
                      {renderScoreCell(gameState.players[0], rowIdx, target)}
                      <div
                        className={`h-full flex items-center justify-center font-black italic text-center border-x border-white/10 px-2 truncate transition-all ${
                          isActiveRow
                            ? 'bg-yellow-500 text-black text-base md:text-xl shadow-[0_0_20px_rgba(250,204,21,0.35)]'
                            : isPastRow
                            ? 'bg-black/50 text-yellow-400/60 text-xs md:text-sm'
                            : 'bg-black/40 text-yellow-400 text-sm md:text-base'
                        }`}
                      >
                        {displayLabel}
                      </div>
                      {renderScoreCell(gameState.players[1], rowIdx, target)}
                    </>
                  ) : (
                    <>
                      {renderScoreCell(gameState.players[0], rowIdx, target)}
                      {renderScoreCell(gameState.players[1], rowIdx, target)}
                      <div
                        className={`h-full flex items-center justify-center font-black italic text-center border-x border-white/10 px-2 truncate transition-all ${
                          isActiveRow
                            ? 'bg-yellow-500 text-black text-base md:text-xl shadow-[0_0_20px_rgba(250,204,21,0.35)]'
                            : isPastRow
                            ? 'bg-black/50 text-yellow-400/60 text-xs md:text-sm'
                            : 'bg-black/40 text-yellow-400 text-sm md:text-base'
                        }`}
                      >
                        {displayLabel}
                      </div>
                      {renderScoreCell(gameState.players[2], rowIdx, target)}
                      {renderScoreCell(gameState.players[3], rowIdx, target)}
                    </>
                  )}
                </div>
              );
            })}
          </div>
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
            <p className="text-xs font-black text-yellow-400 uppercase tracking-[0.4em] mb-2">Halfeertjies Complete</p>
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
      <NewRecordModal show={!!recordData} type={recordData?.type || 'HIGHEST_SCORE'} value={recordData?.value || 0} playerName={recordData?.name || ''} />
    </main>
  );
}