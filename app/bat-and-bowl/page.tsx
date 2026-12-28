'use client';

import { useState, useEffect } from 'react';
import { BatAndBowlEngine, BatAndBowlState } from '@/lib/engines/batAndBowl';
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
import { GooierRoulette } from '@/components/GooierRoulette';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function BatAndBowlPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<BatAndBowlState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [showWinModal, setShowWinModal] = useState(false);
  const [newRecords, setNewRecords] = useState<Array<{ type: 'HIGHEST_SCORE' | 'LOWEST_SCORE'; value: number; username: string }>>([]);
  const [selectedSquad, setSelectedSquad] = useState<Array<{ id: string; username: string; avatar_url: string }>>([]);
  const [isPadExpanded, setIsPadExpanded] = useState(false);
  const [history, setHistory] = useState<BatAndBowlState[]>([]);
  const router = useRouter();

  const handleStartGame = async (selectedPlayers: Array<{ id: string; username: string; avatar_url: string }>) => {
    setShowSquadSelect(false);
    setShowWinModal(false);
    setNewRecords([]);
    setReactionUrl(null);
    setHistory([]);
    try {
      const cleaned = selectedPlayers.map(p => ({ id: String(p.id), username: String(p.username), avatar_url: String(p.avatar_url) }));
      setSelectedSquad(cleaned);
      const id = await ArcadeService.createMultiplayerMatch('bat_and_bowl', cleaned.map(p => p.id));
      const gamePlayers = cleaned.length === 1 
        ? [cleaned[0], { ...cleaned[0], id: 'solo-self', username: cleaned[0].username + ' (Self)', avatar_url: cleaned[0].avatar_url }]
        : cleaned;
      const initialState = BatAndBowlEngine.createInitialState(gamePlayers);
      setMatchId(id);
      setGameState(initialState);
      await ArcadeService.saveGameState(id, initialState);
    } catch (err) { console.error(err); }
  };

  const handleRouletteComplete = async (winnerId: string) => {
    if (!gameState || !matchId) return;
    const nextState = { ...gameState, phase: 'CHOICE' as const, rouletteWinnerId: winnerId };
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const handleChoice = async (role: 'batting' | 'bowling') => {
    if (!gameState || !matchId || !gameState.rouletteWinnerId) return;
    const nextState = BatAndBowlEngine.assignRoles(gameState, gameState.rouletteWinnerId, role);
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const advanceTurn = () => {
    if (!gameState || !matchId || gameState.phase !== 'PLAY') return;
    setHistory((prev) => [...prev.slice(-29), gameState]);
    const nextState = BatAndBowlEngine.endTurn(gameState);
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
    setGameState(prevSnap);
    setReactionUrl(null);
    setShowWinModal(false);
    setNewRecords([]);
    void ArcadeService.saveGameState(matchId, prevSnap);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    setShowWinModal(false);
    setNewRecords([]);
    setReactionUrl(null);
    setHistory([]);
    setMatchId(null);
    setGameState(null);
    setShowSquadSelect(true);
  };

  const recordBatAndBowlRecords = async (finalState: BatAndBowlState, activeMatchId: string) => {
    const innings1Batsman = finalState.players.find(p => p.role === 'bowling');
    const innings2Batsman = finalState.players.find(p => p.role === 'batting');

    const entries: Array<{ id: string; username: string; score: number }> = [];
    if (innings1Batsman && innings1Batsman.id !== 'solo-self' && finalState.innings_1_target !== null) {
      entries.push({ id: innings1Batsman.id, username: innings1Batsman.username, score: finalState.innings_1_target });
    }
    if (innings2Batsman && innings2Batsman.id !== 'solo-self') {
      entries.push({ id: innings2Batsman.id, username: innings2Batsman.username, score: innings2Batsman.score });
    }

    const broken: Array<{ type: 'HIGHEST_SCORE' | 'LOWEST_SCORE'; value: number; username: string }> = [];
    let highEntry: { type: 'HIGHEST_SCORE'; value: number; username: string } | null = null;
    let lowEntry: { type: 'LOWEST_SCORE'; value: number; username: string } | null = null;

    for (const entry of entries) {
      const brokeHigh = await StatsService.updateRecord('ARCADE_BAT_AND_BOWL', 'HIGHEST_SCORE', entry.id, entry.score, activeMatchId);
      if (brokeHigh) {
        highEntry = { type: 'HIGHEST_SCORE', value: entry.score, username: entry.username };
      }
      const brokeLow = await StatsService.updateRecord('ARCADE_BAT_AND_BOWL', 'LOWEST_SCORE', entry.id, entry.score, activeMatchId);
      if (brokeLow) {
        lowEntry = { type: 'LOWEST_SCORE', value: entry.score, username: entry.username };
      }
    }

    if (highEntry) broken.push(highEntry);
    if (lowEntry) broken.push(lowEntry);
    if (broken.length > 0) {
      setNewRecords(broken);
      SoundService.play('record');
    }
  };

  const handleEndTurn = () => {
    if (!gameState || !matchId || gameState.phase !== 'PLAY') return;
    advanceImmediately();
  };

  const onThrow = async (score: number, multiplier: number, label: string) => {
    if (!gameState || !matchId || gameState.phase !== 'PLAY' || isHoldingRef.current || gameState.turnLocked || gameState.dartsThrown.length >= 3) return;
    setHistory((prev) => [...prev.slice(-29), gameState]);
    const nextState = BatAndBowlEngine.handleThrow(gameState, { score, multiplier, raw: label });
    if (nextState.phase === 'FINISHED') {
        cancelTurnHold();
        SoundService.play('win');
        const winGif = GifService.getRandomGifUrl('WINNER');
        if (winGif) {
          setShowWinModal(false);
          setReactionUrl(winGif);
        } else {
          setShowWinModal(true);
        }
        if (nextState.winnerId && nextState.winnerId !== 'solo-self') {
          void MatchService.finishMatch(matchId, nextState.winnerId);
        }
        void recordBatAndBowlRecords(nextState, matchId);
    } else if (nextState.phase === 'PLAY' && (nextState.turnLocked || nextState.dartsThrown.length >= 3)) {
      markTurnComplete();
    }
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  useAutodarts({
    enabled: !!matchId && gameState?.phase === 'PLAY' && !gameState?.winnerId,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      if (!isHoldingRef.current && (!gameState || (!gameState.turnLocked && gameState.dartsThrown.length < 3))) {
        void onThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      if (gameState && gameState.dartsThrown.length > 0 && !gameState.winnerId) {
        requestTakeoutAdvance();
      }
    },
  });

  if (showSquadSelect) return (
    <div className="relative min-h-screen bg-black">
      <SquadSelect gameName="Bat & Bowl" minPlayers={1} maxPlayers={2} onStart={handleStartGame} onCancel={() => router.push('/')} />
      <div className="fixed bottom-10 right-10 z-[1000]">
        <GameInfo title="Bat & Bowl" color="#00FF66" rules={["Roulette winner chooses role.","Batsman: score on any segment.","Bowler: hit 1-10 in order.","Roles swap at 10 wickets."]} />
      </div>
    </div>
  );

  if (!gameState) return null;

  if (gameState.phase === 'ROULETTE') return <GooierRoulette players={gameState.players} onComplete={handleRouletteComplete} />;

  if (gameState.phase === 'CHOICE') {
    const tossWinner = gameState.players.find(p => p.id === gameState.rouletteWinnerId);
    return (
      <main className="min-h-screen bg-[#020617] flex flex-col items-center justify-center p-6 text-white text-center animate-in fade-in">
        <div className="relative z-10 flex flex-col items-center">
            <img src={tossWinner?.avatar_url} className="w-48 h-48 rounded-full border-8 border-cyan-400 object-cover bg-black mb-8 shadow-2xl" />
            <h2 className="text-6xl font-black italic uppercase mb-16">{tossWinner?.username} WON TOSS!</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-5xl">
                <button onClick={() => handleChoice('batting')} className="bg-white text-black p-12 rounded-[3.5rem] font-black text-5xl hover:bg-[#00FF66] transition-all uppercase italic">Bat</button>
                <button onClick={() => handleChoice('bowling')} className="bg-red-600 text-white p-12 rounded-[3.5rem] font-black text-5xl hover:bg-red-500 transition-all uppercase italic">Bowl</button>
            </div>
        </div>
      </main>
    );
  }

  const batsman = gameState.players.find(p => p.role === 'batting')!;
  const bowler = gameState.players.find(p => p.role === 'bowling')!;
  const currentPlayer = gameState.players[gameState.currentTurnIndex];

  return (
    <main className="h-screen w-full grid grid-rows-[60px_1fr_min-content] bg-[#020617] text-white overflow-hidden relative">
      <div className="w-full flex justify-between items-center px-10 py-2 bg-black/40 border-b border-white/5 z-20">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-6 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition">QUIT</Link>
        <p className="text-[#00FF66] font-black uppercase text-[10px] tracking-[0.3em] italic">Innings {gameState.innings}</p>
        <AutodartsStatusBadge />
      </div>

      <div className="relative z-10 flex items-center justify-center p-4 h-full overflow-hidden">
        <div className={`transition-all duration-1000 w-full max-w-[1800px] flex items-center justify-between gap-4 h-full ${isPadExpanded ? 'scale-90' : 'scale-105'}`}>
            <div className={`p-8 rounded-[4rem] border-4 transition-all w-80 flex flex-col justify-center shrink-0 ${currentPlayer.role === 'batting' ? 'border-[#00FF66] bg-[#00FF66]/5' : 'border-slate-900 opacity-40'}`}>
                <div className="flex flex-col items-center mb-6"><img src={batsman.avatar_url} className="w-24 h-24 rounded-full border-4 border-white/10 object-cover bg-black" /><h3 className="text-xl font-black uppercase text-white mt-2">{batsman.username}</h3></div>
                <div className="text-8xl font-black text-center">{batsman.score}</div>
                {gameState.innings === 2 && <div className="mt-8 bg-[#00FF66]/10 border-2 border-[#00FF66] p-4 rounded-3xl text-center"><p className="text-[10px] uppercase">Needed</p><span className="text-4xl font-black">{Math.max(0, (gameState.innings_1_target! + 1) - batsman.score)}</span></div>}
            </div>

            <div className="flex-1 flex flex-col items-center justify-center gap-3 h-full min-w-0">
                <VisitDartsBar
                  darts={gameState.dartsThrown}
                  showTotal={currentPlayer.role === 'batting'}
                  canUndo={history.length > 0}
                  onUndoLast={handleUndo}
                  awaitingTakeout={isHoldingTurn || Boolean(gameState.turnLocked) || gameState.dartsThrown.length >= 3}
                  onNextTurn={handleEndTurn}
                  compact
                />
                <div
                  className={`transition-all duration-500 flex items-center justify-center shrink-0 ${
                    isPadExpanded
                      ? 'h-[min(42vh,400px)] w-[min(42vh,400px)]'
                      : 'h-[min(58vh,580px)] w-[min(58vh,580px)]'
                  }`}
                >
                    <VisualDartboard lastDarts={gameState.dartsThrown} highlight={currentPlayer.role === 'bowling' ? (bowler.wickets + 1) : null} />
                </div>
            </div>

            <div className={`p-8 rounded-[4rem] border-4 transition-all w-80 flex flex-col justify-center shrink-0 ${currentPlayer.role === 'bowling' ? 'border-red-600 bg-red-950/10' : 'border-slate-900 opacity-40'}`}>
                <div className="flex flex-col items-center mb-8"><img src={bowler.avatar_url} className="w-24 h-24 rounded-full border-4 border-white/10 object-cover bg-black" /><h3 className="text-xl font-black uppercase text-white mt-2">{bowler.username}</h3></div>
                <div className="grid grid-cols-5 gap-2 px-4">
                    {[1,2,3,4,5,6,7,8,9,10].map(w => (<div key={w} className={`aspect-square rounded-xl flex items-center justify-center text-xl font-black border-2 ${w <= bowler.wickets ? 'bg-red-600 border-red-500' : w === bowler.wickets + 1 ? 'border-[#00FF66] text-[#00FF66] animate-pulse' : 'border-slate-800'}`}>{w <= bowler.wickets ? 'X' : w}</div>))}
                </div>
                <p className="text-center text-xl font-black uppercase text-red-500 mt-4">{bowler.wickets}/10 WKTS</p>
            </div>
        </div>
      </div>

      {!gameState.winnerId && (
        <div className="w-full flex justify-center z-30">
          <ArcadeNumpad
            activeGooierName={currentPlayer?.username}
            dartsThrownCount={gameState.dartsThrown.length}
            lastDarts={gameState.dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || Boolean(gameState.turnLocked) || gameState.dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={onThrow}
            onEndTurn={handleEndTurn}
            onToggle={(e) => setIsPadExpanded(e)}
            color={currentPlayer?.role === 'batting' ? "#00FF66" : "#dc2626"}
          />
        </div>
      )}
      {gameState.phase === 'FINISHED' && showWinModal && (() => {
        const winner = gameState.players.find(p => p.id === gameState.winnerId) ?? batsman;
        const winnerRole = winner.role === 'batting' ? 'Chased Down The Target' : 'Bowled Them Out';
        return (
          <div className="fixed inset-0 z-[1000] bg-black/95 backdrop-blur-md flex items-center justify-center p-6 animate-in zoom-in duration-300">
            <div className="relative bg-[#0a0a1a] border-4 border-[#00FF66] p-10 rounded-[3rem] max-w-xl w-full text-center shadow-[0_0_60px_rgba(0,255,102,0.2)]">
              <p className="text-xs font-black text-[#00FF66] uppercase tracking-[0.4em] mb-2">{winnerRole}</p>
              <h2 className="text-6xl md:text-7xl font-black italic text-[#00FF66] uppercase mb-6 tracking-tighter">VICTORY!</h2>
              <img
                src={winner.avatar_url}
                className="w-36 h-36 rounded-full border-4 border-[#00FF66] mx-auto mb-4 object-cover bg-black shadow-2xl"
                alt={winner.username}
              />
              <p className="text-4xl font-black text-white uppercase italic mb-4">{winner.username}</p>
              <div className="flex items-center justify-center gap-6 text-sm font-black uppercase tracking-wider text-slate-300 bg-black/50 border border-white/10 rounded-2xl py-3 px-5 mb-8">
                <div>
                  <p className="text-[10px] text-slate-500">Runs</p>
                  <p className="text-2xl text-[#00FF66] tabular-nums">{batsman.score}</p>
                </div>
                {gameState.innings_1_target !== null && (
                  <>
                    <div className="h-8 w-px bg-white/10" />
                    <div>
                      <p className="text-[10px] text-slate-500">Target</p>
                      <p className="text-2xl text-white tabular-nums">{gameState.innings_1_target + 1}</p>
                    </div>
                  </>
                )}
                <div className="h-8 w-px bg-white/10" />
                <div>
                  <p className="text-[10px] text-slate-500">Wickets</p>
                  <p className="text-2xl text-red-400 tabular-nums">{bowler.wickets}/10</p>
                </div>
              </div>
              {newRecords.length > 0 && (
                <div className="mb-6 bg-amber-500/10 border-2 border-amber-400/60 rounded-2xl px-4 py-3 flex flex-col gap-1">
                  <p className="text-[10px] font-black text-amber-400 uppercase tracking-[0.35em]">New Bar Record</p>
                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-black uppercase text-white">
                    {newRecords.map((rec) => (
                      <span key={rec.type}>
                        {rec.type === 'HIGHEST_SCORE' ? 'Highest' : 'Lowest'}: {rec.value} ({rec.username})
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <button
                  onClick={() => handleStartGame(selectedSquad)}
                  className="bg-[#00FF66] text-black py-4 rounded-2xl font-black text-xl hover:brightness-110 transition uppercase italic cursor-pointer"
                >
                  Rematch
                </button>
                <button
                  onClick={() => router.push('/')}
                  className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition uppercase italic cursor-pointer"
                >
                  Lobby
                </button>
                <button
                  onClick={handleChangePlayers}
                  className="col-span-2 bg-slate-800/80 text-slate-200 border border-slate-600 py-3.5 rounded-2xl font-black text-sm hover:bg-slate-700 hover:text-white transition uppercase tracking-wider italic cursor-pointer"
                >
                  Restart with Different Players
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <ReactionOverlay
        url={reactionUrl}
        onFinished={() => {
          setReactionUrl(null);
          if (gameState.phase === 'FINISHED') {
            setShowWinModal(true);
          }
        }}
      />
    </main>
  );
}