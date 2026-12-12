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
import { VisualDartboard } from '@/components/VisualDartboard';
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
  const [isPadExpanded, setIsPadExpanded] = useState(false);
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

  const getVisualHighlight = () => {
    if (currentTarget.type === 'TARGET_SCORE') return null;
    if (currentTarget.type === 'BULL') return 'BULL';
    if (currentTarget.type === 'ANY_DOUBLE') return 'ANY_DOUBLE';
    if (currentTarget.type === 'ANY_TRIPLE') return 'ANY_TRIPLE';
    return Number(currentTarget.type);
  };

  return (
    <main className="h-screen w-full grid grid-rows-[60px_auto_1fr_auto] bg-[#020205] text-white overflow-hidden relative transition-all duration-500">
      
      <div className="w-full flex justify-between items-center px-10 py-2 bg-black/40 border-b border-white/5 z-20">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-6 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition shadow-lg">BACK TO LOBBY</Link>
        <h1 className="text-xl font-black italic text-yellow-500 uppercase">Halfeertjies</h1>
        <AutodartsStatusBadge />
      </div>

      <div className="w-full flex gap-2 overflow-x-auto no-scrollbar py-3 px-10 border-b border-white/5 bg-white/5 shrink-0">
        {gameState.targets.map((t, i) => (
          <div key={i} className={`flex-shrink-0 px-5 py-2 rounded-xl border-2 font-black italic text-[10px] transition-all duration-500 ${
            !gameState.isFinished && i === gameState.roundIndex
              ? 'bg-yellow-500 border-white scale-110 text-black shadow-lg'
              : gameState.isFinished || i < gameState.roundIndex
              ? 'opacity-40 border-yellow-500/30 text-yellow-300'
              : 'opacity-30 border-slate-800'
          }`}>{t.label}</div>
        ))}
      </div>

      <div className="flex-grow min-h-0 flex flex-col items-center justify-between p-3 gap-2 overflow-hidden relative">
        <div className={`grid gap-3 w-full max-w-7xl shrink-0 transition-all duration-700 ${isPadExpanded ? 'scale-95 opacity-60' : 'scale-100'} ${gameState.players.length <= 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
            {gameState.players.map((p, idx) => {
              const isActive = idx === gameState.currentTurnIndex && gameState.phase === 'PLAY';
              return (
                <div key={p.id} className={`p-3 rounded-[1.75rem] border-4 transition-all duration-500 ${
                    isActive ? 'border-yellow-500 bg-yellow-500/5 shadow-2xl scale-[1.02]' : 'border-slate-900 opacity-40'
                }`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img src={p.avatar_url} className="w-12 h-12 rounded-full border-2 border-white/20 object-cover bg-black shadow-lg" alt="" />
                        <div>
                            <p className="text-[10px] font-black text-yellow-500 leading-none mb-1">{p.username}</p>
                            <p className="text-3xl font-black tabular-nums tracking-tighter">{p.score}</p>
                        </div>
                      </div>
                      {isActive && pendingTargetPoints > 0 && (
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-sm font-black tabular-nums">
                          +{pendingTargetPoints}
                        </span>
                      )}
                    </div>
                </div>
              );
            })}
        </div>

        <VisitDartsBar
          darts={gameState.dartsThrown}
          showTotal={true}
          canUndo={history.length > 0}
          onUndoLast={handleUndo}
          awaitingTakeout={isHoldingTurn || Boolean(gameState.turnResolved) || gameState.dartsThrown.length >= 3}
          onNextTurn={handleEndTurn}
          compact
        />

        <div className="flex flex-row items-center justify-center gap-12 flex-1 min-h-0">
            <div
              className={`transition-all duration-500 flex items-center justify-center shrink-0 ${
                isPadExpanded
                  ? 'h-[min(34vh,300px)] w-[min(34vh,300px)]'
                  : 'h-[min(45vh,440px)] w-[min(45vh,440px)]'
              }`}
            >
                <VisualDartboard lastDarts={gameState.dartsThrown} highlight={getVisualHighlight()} />
            </div>
            <div className="flex flex-col items-center text-center">
                <p className="text-xs font-black text-yellow-500 uppercase mb-2 opacity-50 italic">Must Hit</p>
                <div className="flex flex-row items-center gap-10">
                    <h2 className="text-[10rem] leading-none font-black italic text-white drop-shadow-[0_0_60px_rgba(250,204,21,0.4)] tabular-nums">
                        {currentTarget.value || currentTarget.label}
                    </h2>
                    {remainingForExact !== null && (
                        <div className="bg-cyan-500/10 border-2 border-cyan-400/50 p-6 rounded-[2.5rem] shadow-[0_0_50px_rgba(34,211,238,0.2)] animate-pulse">
                            <p className="text-[10px] font-black text-cyan-400 uppercase tracking-[0.4em] mb-2">Remaining</p>
                            <p className="text-7xl font-black italic text-white tabular-nums leading-none">{remainingForExact}</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
      </div>

      {!gameState.isFinished && (
        <div className="w-full flex justify-center z-30">
          <ArcadeNumpad 
            activeGooierName={currentPlayer.username}
            dartsThrownCount={gameState.dartsThrown.length}
            lastDarts={gameState.dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || Boolean(gameState.turnResolved) || gameState.dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={handleHit}
            onEndTurn={handleEndTurn}
            onToggle={(e) => setIsPadExpanded(e)}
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
                className="bg-yellow-500 text-black py-4 rounded-2xl font-black text-xl hover:bg-yellow-400 transition uppercase italic"
              >
                REMATCH
              </button>
              <button
                onClick={() => router.push('/')}
                className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition uppercase italic"
              >
                LOBBY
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