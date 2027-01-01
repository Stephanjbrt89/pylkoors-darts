'use client';

import { useState, useEffect } from 'react';
import { ATWEngine, ATWState, ATW_TARGETS } from '@/lib/engines/atw';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { SoundService } from '@/lib/services/soundService';
import { GifService } from '@/lib/services/gifService';
import { SquadSelect } from '@/components/SquadSelect';
import { ArcadeLogo } from '@/components/ArcadeLogo';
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

export default function AroundTheWorldPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<ATWState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [dartCount, setDartCount] = useState(0);
  const [recordData, setRecordData] = useState<any>(null);
  const [selectedSquad, setSelectedSquad] = useState<Array<{ id: string; username: string; avatar_url: string }>>([]);
  const [isPadExpanded, setIsPadExpanded] = useState(false);
  const [history, setHistory] = useState<Array<{ gameState: ATWState; dartCount: number }>>([]);
  const router = useRouter();

  const handleStartGame = async (selectedPlayers: any[]) => {
    cancelTurnHold();
    setShowSquadSelect(false);
    setSelectedSquad(selectedPlayers);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    try {
      const cleaned = selectedPlayers.map(p => ({ 
        id: String(p.id), 
        username: String(p.username), 
        avatar_url: String(p.avatar_url) 
      }));
      const id = await ArcadeService.createMultiplayerMatch('ARCADE_ATW', cleaned.map(p => p.id));
      const initialState = ATWEngine.createInitialState(cleaned);
      setMatchId(id);
      setGameState(initialState);
      setDartCount(0);
      await ArcadeService.saveGameState(id, initialState);
    } catch (err) { console.error(err); }
  };

  const handleRouletteComplete = async (winnerId: string) => {
    if (!gameState || !matchId) return;
    const winnerIdx = gameState.players.findIndex(p => p.id === winnerId);
    const reordered = [...gameState.players.slice(winnerIdx), ...gameState.players.slice(0, winnerIdx)];
    const nextState = { ...gameState, players: reordered, phase: 'PLAY' as const, currentTurnIndex: 0 };
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const advanceTurn = () => {
    if (!gameState || !matchId || gameState.isFinished) return;
    setHistory((prev) => [...prev.slice(-29), { gameState, dartCount }]);
    const nextState = ATWEngine.endTurn(gameState);
    setGameState(nextState);
    void ArcadeService.saveGameState(matchId, nextState);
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
    if (history.length === 0 || !matchId) return;
    cancelTurnHold();
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setGameState(prevSnap.gameState);
    setDartCount(prevSnap.dartCount);
    setReactionUrl(null);
    setRecordData(null);
    void ArcadeService.saveGameState(matchId, prevSnap.gameState);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    setMatchId(null);
    setGameState(null);
    setDartCount(0);
    setShowSquadSelect(true);
  };

  const handleHit = async (score: number, multiplier: number, label: string) => {
    if (!gameState || !matchId || gameState.isFinished || isHoldingRef.current || gameState.dartsThrown.length >= 3) return;
    setHistory((prev) => [...prev.slice(-29), { gameState, dartCount }]);
    const currentTotalDarts = dartCount + 1;
    setDartCount(currentTotalDarts);
    const currentPlayer = gameState.players[gameState.currentTurnIndex];
    const nextState = ATWEngine.handleThrow(gameState, { score, multiplier, raw: label });

    if (nextState.isFinished && nextState.winnerId) {
      cancelTurnHold();
      const wasBroken = await StatsService.updateRecord('ARCADE_ATW', 'FEWEST_DARTS', nextState.winnerId, currentTotalDarts, matchId);
      if (wasBroken) {
        SoundService.play('record');
        setReactionUrl(GifService.getRandomGifUrl('RECORD'));
        setRecordData({ type: 'FEWEST_DARTS', value: currentTotalDarts, name: currentPlayer.username });
      } else {
        SoundService.play('win');
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
      }
      await MatchService.finishMatch(matchId, nextState.winnerId);
    } else if (nextState.dartsThrown.length >= 3) {
      markTurnComplete();
    }
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const handleEndTurn = () => {
    if (!gameState || !matchId || gameState.isFinished) return;
    advanceImmediately();
  };

  useAutodarts({
    enabled: !!matchId && gameState?.phase === 'PLAY' && !gameState?.isFinished,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      if (!isHoldingRef.current && (!gameState || gameState.dartsThrown.length < 3)) {
        void handleHit(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      if (gameState && gameState.dartsThrown.length > 0 && !gameState.isFinished) {
        requestTakeoutAdvance();
      }
    },
  });

  if (showSquadSelect) return (
    <div className="relative min-h-screen bg-black">
      <SquadSelect gameName="ATW Journey" onStart={handleStartGame} onCancel={() => router.push('/')} />
      <div className="fixed bottom-10 right-10 z-[1000]">
        <GameInfo title="ATW Journey" color="#00f2ff" rules={["Hit numbers 1-20 in order, then Bullseye.", "Doubles skip 1 number; Triples skip 2.", "Finish on fewer darts to set a Bar Record."]} />
      </div>
    </div>
  );

  if (!gameState) return null;

  if (gameState.phase === 'DIDDLE') {
    return <GooierRoulette players={gameState.players} onComplete={handleRouletteComplete} />;
  }

  const currentPlayer = gameState.players[gameState.currentTurnIndex];
  const currentTarget = ATW_TARGETS[currentPlayer.currentTargetIndex];

  return (
    <main className="h-screen w-full grid grid-rows-[60px_1fr_min-content] bg-[#020817] text-white overflow-hidden relative">
      <div className="w-full flex justify-between items-center px-10 py-2 bg-black/40 border-b border-white/5 z-20">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-6 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition">LOBBY</Link>
        <div className="text-center"><h1 className="text-xl font-black italic tracking-[0.3em] uppercase text-cyan-400">ATW Journey</h1></div>
        <div className="flex items-center gap-4">
          <AutodartsStatusBadge />
          <div className="text-right"><p className="text-[9px] font-black text-slate-500 uppercase leading-none mb-1">Darts</p><p className="text-2xl font-black text-white tabular-nums leading-none">{dartCount}</p></div>
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center p-3 gap-2 h-full overflow-hidden">
        <div className="w-full max-w-[1400px] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-1 shrink-0">
            {gameState.players.map((p, idx) => (
                <div key={p.id} className={`p-3 rounded-[1.75rem] border-4 transition-all duration-500 ${idx === gameState.currentTurnIndex && !gameState.isFinished ? 'border-cyan-500 bg-cyan-950/20 shadow-2xl scale-105' : 'border-slate-900 opacity-40'}`}>
                    <div className="flex justify-between items-center mb-2">
                        <div className="flex items-center gap-3">
                            <img src={p.avatar_url} className="w-9 h-9 rounded-full border-2 border-white/20 object-cover bg-black" alt="" />
                            <p className="font-black uppercase italic text-sm truncate">{p.username}</p>
                        </div>
                        <span className="bg-cyan-500 text-black px-2 py-0.5 rounded text-[10px] font-black italic">TGT: {ATW_TARGETS[p.currentTargetIndex] === 25 ? 'BULL' : ATW_TARGETS[p.currentTargetIndex]}</span>
                    </div>
                    <div className="w-full h-1.5 bg-black rounded-full overflow-hidden flex">
                        <div className="h-full bg-cyan-500 transition-all duration-700 shadow-[0_0_10px_cyan]" style={{ width: `${(p.currentTargetIndex / ATW_TARGETS.length) * 100}%` }} />
                    </div>
                </div>
            ))}
        </div>

        <VisitDartsBar
          darts={gameState.dartsThrown}
          canUndo={history.length > 0}
          onUndoLast={handleUndo}
          awaitingTakeout={isHoldingTurn || gameState.dartsThrown.length >= 3}
          onNextTurn={handleEndTurn}
          compact
        />

        <div className="flex items-center justify-center gap-12 w-full flex-1 min-h-0">
            <div
              className={`transition-all duration-500 flex items-center justify-center shrink-0 ${
                isPadExpanded
                  ? 'h-[min(36vh,340px)] w-[min(36vh,340px)]'
                  : 'h-[min(50vh,500px)] w-[min(50vh,500px)]'
              }`}
            >
                <VisualDartboard lastDarts={gameState.dartsThrown} highlight={currentTarget} />
            </div>
            {!gameState.isFinished && (
                <div className="hidden xl:flex flex-col items-center text-center animate-in slide-in-from-right-10 duration-700">
                    <p className="text-xs font-black text-cyan-400 uppercase tracking-[0.6em] mb-4 opacity-50 italic">Target</p>
                    <h2 className="text-[12rem] leading-none font-black italic text-white drop-shadow-[0_0_60px_rgba(250,242,255,0.4)] tabular-nums">{currentTarget === 25 ? 'B' : currentTarget}</h2>
                </div>
            )}
        </div>
      </div>

      {!gameState.isFinished && (
        <div className="w-full flex justify-center z-30">
          <ArcadeNumpad
            activeGooierName={currentPlayer.username}
            dartsThrownCount={gameState.dartsThrown.length}
            lastDarts={gameState.dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || gameState.dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={handleHit}
            onEndTurn={handleEndTurn}
            onToggle={setIsPadExpanded}
            color="#00f2ff"
          />
        </div>
      )}

      {gameState.isFinished && !recordData && (() => {
        const winner = gameState.players.find(p => p.id === gameState.winnerId) ?? currentPlayer;
        return (
          <div className="fixed inset-0 z-[1000] bg-black/95 flex items-center justify-center p-6 animate-in zoom-in">
            <div className="relative bg-[#0a0a1a] border-4 border-cyan-500 p-10 rounded-[3rem] max-w-xl w-full text-center shadow-2xl">
              <p className="text-xs font-black text-cyan-400 uppercase tracking-[0.4em] mb-2">Journey Complete</p>
              <h2 className="text-6xl font-black italic text-cyan-400 uppercase mb-6 tracking-tighter">WINNER!</h2>
              <img src={winner.avatar_url} className="w-32 h-32 rounded-full border-4 border-cyan-400 mx-auto mb-4 object-cover bg-black shadow-2xl" alt={winner.username} />
              <p className="text-4xl font-black text-white uppercase italic mb-2">{winner.username}</p>
              <p className="text-2xl font-black text-cyan-300 tabular-nums mb-8">{dartCount} DARTS</p>
              <div className="grid grid-cols-2 gap-4">
                <button onClick={() => handleStartGame(selectedSquad.length > 0 ? selectedSquad : gameState.players)} className="bg-cyan-400 text-black py-4 rounded-2xl font-black text-xl hover:bg-cyan-300 transition uppercase italic cursor-pointer">Rematch</button>
                <button onClick={() => router.push('/')} className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition uppercase italic cursor-pointer">Lobby</button>
                <button onClick={handleChangePlayers} className="col-span-2 bg-slate-800/80 text-slate-200 border border-slate-600 py-3.5 rounded-2xl font-black text-sm hover:bg-slate-700 hover:text-white transition uppercase tracking-wider italic cursor-pointer">Rematch with Different Players</button>
              </div>
            </div>
          </div>
        );
      })()}

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
      <NewRecordModal
        show={!!recordData}
        type={recordData?.type}
        value={recordData?.value}
        playerName={recordData?.name}
        onClose={() => setRecordData(null)}
      />
    </main>
  );
}