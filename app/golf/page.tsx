'use client';

import { useState, useEffect, useMemo } from 'react';
import { GolfEngine, GolfState } from '@/lib/engines/golf';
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
import { NewRecordModal, type BrokenRecordEntry } from '@/components/NewRecordModal';
import { GolfScorecard } from '@/components/GolfScorecard';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function GolfPage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GolfState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [showHoleSelect, setShowHoleSelect] = useState(false);
  const [selectedSquad, setSelectedSquad] = useState<any[]>([]);
  const [isPadExpanded, setIsPadExpanded] = useState(false);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{
    type: string;
    value: number;
    name: string;
    extraRecords: BrokenRecordEntry[];
  } | null>(null);
  const [showStatsOverlay, setShowStatsOverlay] = useState<any | null>(null);
  const [history, setHistory] = useState<GolfState[]>([]);
  const router = useRouter();

  const handleSquadConfirmed = (players: any[]) => {
    setSelectedSquad(players);
    setShowSquadSelect(false);
    setShowHoleSelect(true);
  };

  const handleStartGame = async (holes: 9 | 18) => {
    cancelTurnHold();
    setShowHoleSelect(false);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    setShowStatsOverlay(null);
    try {
      const id = await ArcadeService.createMultiplayerMatch('ARCADE_GOLF', selectedSquad.map(p => p.id));
      const initial = GolfEngine.createInitialState(selectedSquad, holes);
      setMatchId(id);
      setGameState(initial);
      await ArcadeService.saveGameState(id, initial);
    } catch (err) { console.error(err); }
  };

  const triggerTurnRecap = (player: any) => {
    setShowStatsOverlay(player);
    setTimeout(() => { setShowStatsOverlay(null); }, 4000);
  };

  const bankTurn = async () => {
    if (!gameState || !matchId || gameState.isFinished || gameState.currentVisitDarts.length === 0) return;
    setHistory((prev) => [...prev.slice(-29), gameState]);
    const playerBanking = gameState.players[gameState.currentTurnIndex];
    const bankedHole = gameState.currentHole;
    const nextState = GolfEngine.bankAndAdvance(gameState);
    
    if (nextState.isFinished) {
      cancelTurnHold();
      void handleMatchEnd(nextState, matchId);
    } else {
      const updatedPlayer = nextState.players.find(p => p.id === playerBanking.id);
      const holeScore = updatedPlayer?.holeScores[bankedHole];
      if (typeof holeScore === 'number' && holeScore < 0) {
        SoundService.play('180');
        setReactionUrl(GifService.getRandomGifUrl('BOOM'));
      }
      triggerTurnRecap(updatedPlayer);
    }
    
    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(() => {
    void bankTurn();
  });

  const handleUndo = () => {
    if (history.length === 0 || !matchId) return;
    cancelTurnHold();
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setGameState(prevSnap);
    setShowStatsOverlay(null);
    setReactionUrl(null);
    void ArcadeService.saveGameState(matchId, prevSnap);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    setShowStatsOverlay(null);
    setMatchId(null);
    setGameState(null);
    setShowHoleSelect(false);
    setShowSquadSelect(true);
  };

  const onThrow = async (score: number, multiplier: number, label: string) => {
    if (!gameState || !matchId || gameState.isFinished || isHoldingRef.current || gameState.currentVisitDarts.length >= 3) return;
    setHistory((prev) => [...prev.slice(-29), gameState]);

    if (score === 50 || (score === 25 && multiplier === 2)) {
        SoundService.play('win');
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
    } else if (multiplier === -1 || multiplier === 0) {
        SoundService.play('bust');
        setReactionUrl(GifService.getRandomGifUrl('BUST'));
    }

    const nextState = GolfEngine.handleThrow(gameState, { score, multiplier, raw: label });
    if (nextState.currentVisitDarts.length >= 3) {
      markTurnComplete();
    }

    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  const handleMatchEnd = async (finalState: GolfState, mId: string) => {
    const winner = finalState.players.find(p => p.id === finalState.winnerId);
    if (!winner) return;
    SoundService.play('win');
    setReactionUrl(GifService.getRandomGifUrl('WINNER'));
    await MatchService.finishMatch(mId, winner.id);
    let lowEntry: { type: 'LOWEST_SCORE'; value: number; name: string } | null = null;
    let highEntry: { type: 'HIGHEST_SCORE'; value: number; name: string } | null = null;
    for (const p of finalState.players) {
      // Record both high and low (Low is best)
      const brokeLow = await StatsService.updateRecord(`GOLF_${finalState.totalHoles}`, 'LOWEST_SCORE', p.id, p.totalScore, mId);
      if (brokeLow) {
        lowEntry = { type: 'LOWEST_SCORE', value: p.totalScore, name: p.username };
      }
      const brokeHigh = await StatsService.updateRecord(`GOLF_${finalState.totalHoles}`, 'HIGHEST_SCORE', p.id, p.totalScore, mId);
      if (brokeHigh) {
        highEntry = { type: 'HIGHEST_SCORE', value: p.totalScore, name: p.username };
      }
    }
    const primary = lowEntry || highEntry;
    if (primary) {
      const extras: BrokenRecordEntry[] = [];
      if (lowEntry && highEntry) {
        extras.push({
          type: highEntry.type,
          value: highEntry.value,
          label: `Highest Score (${highEntry.name})`,
        });
      }
      SoundService.play('record');
      setReactionUrl(GifService.getRandomGifUrl('RECORD'));
      setRecordData({
        type: primary.type,
        value: primary.value,
        name: primary.name,
        extraRecords: extras,
      });
    }
  };

  useAutodarts({
    enabled: !!matchId && !!gameState && !gameState.isFinished,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      if (!isHoldingRef.current && (!gameState || gameState.currentVisitDarts.length < 3)) {
        void onThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      if (gameState && gameState.currentVisitDarts.length > 0 && !gameState.isFinished) {
        requestTakeoutAdvance();
      }
    },
  });

  const dartsStatus = useMemo(() => {
    if (!gameState) return [];
    return gameState.currentVisitDarts.map(d => {
        const s = GolfEngine.evalGolfDart(d, gameState.currentHole);
        return s <= 0 ? 'hit' : 'miss';
    });
  }, [gameState]);

  if (showSquadSelect) return <SquadSelect gameName="Darts Golf" onStart={handleSquadConfirmed} onCancel={() => router.push('/')} />;
  if (showHoleSelect) return (
    <main className="min-h-screen relative flex flex-col items-center justify-center p-6 text-white bg-black">
      <div className="absolute inset-0 z-0"><img src="/golf-bg.jpg" className="w-full h-full object-cover grayscale opacity-30" alt="" /></div>
      <div className="relative z-10 text-center">
        <h2 className="text-5xl font-black italic text-emerald-400 mb-12 uppercase tracking-tighter">Choose Course</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl">
            <button onClick={() => handleStartGame(9)} className="bg-white/10 backdrop-blur-md border-4 border-white/20 p-12 rounded-[3rem] hover:border-emerald-500 transition-all text-6xl font-black italic">9 HOLES</button>
            <button onClick={() => handleStartGame(18)} className="bg-white/10 backdrop-blur-md border-4 border-white/20 p-12 rounded-[3rem] hover:border-emerald-500 transition-all text-6xl font-black italic">18 HOLES</button>
        </div>
      </div>
    </main>
  );

  if (!gameState) return null;
  const currentPlayer = gameState.players[gameState.currentTurnIndex];
  const lastDart = gameState.currentVisitDarts[gameState.currentVisitDarts.length - 1];
  const pendingScore = lastDart ? GolfEngine.evalGolfDart(lastDart, gameState.currentHole) : null;

  return (
    <main className="h-screen w-full grid grid-rows-[60px_1fr_min-content] text-white overflow-hidden relative transition-all duration-500 bg-black">
      <div className="fixed inset-0 z-0 pointer-events-none">
        <img src="/golf-bg.jpg" className="w-full h-full object-cover" alt="" />
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" />
      </div>

      <div className="w-full flex justify-between items-center px-10 py-2 bg-black/60 backdrop-blur-md border-b border-white/10 z-20 shrink-0">
        <Link href="/" className="bg-slate-900 border border-slate-700 px-6 py-2 rounded-full text-[10px] font-black uppercase hover:bg-red-600 transition">LOBBY</Link>
        <div className="text-center">
            <p className="text-emerald-400 font-black uppercase text-[10px] tracking-[0.3em]">Hole {gameState.currentHole} / {gameState.totalHoles}</p>
            <h1 className="text-xl font-black italic uppercase text-white leading-none">Pylkoors Golf Club</h1>
        </div>
        <div className="flex items-center gap-3">
          <AutodartsStatusBadge />
          <GameInfo title="Golf" color="#10b981" rules={["Last dart thrown counts.", "Bank early to save score.", "Bunker = +2, Water = +3.", "Under Par (Negative) is good!"]} />
        </div>
      </div>

      <div className="relative z-10 flex items-center justify-center px-4 md:px-6 pb-2 overflow-hidden h-full min-h-0">
        <div className={`w-full max-w-[2100px] flex items-center justify-between gap-4 md:gap-6 h-full min-h-0 transition-all duration-1000 ${isPadExpanded ? 'scale-95' : 'scale-100'}`}>
            <div className={`w-[38vw] min-w-[420px] max-w-[740px] h-full min-h-0 flex flex-col justify-center gap-4 overflow-y-auto no-scrollbar shrink-0 py-3 transition-all duration-700 ${isPadExpanded ? 'opacity-60' : 'opacity-100'}`}>
                {gameState.players.map((p, idx) => (
                    <div
                      key={p.id}
                      className={`w-full backdrop-blur-md rounded-[1.75rem] overflow-hidden flex-1 min-h-0 ${
                        gameState.players.length === 1
                          ? gameState.totalHoles === 18
                            ? 'max-h-[78%]'
                            : 'max-h-[62%]'
                          : gameState.players.length === 2
                          ? gameState.totalHoles === 18
                            ? 'max-h-[48%]'
                            : 'max-h-[46%]'
                          : 'min-h-[160px]'
                      }`}
                    >
                        <GolfScorecard player={p} totalHoles={gameState.totalHoles} isActive={idx === gameState.currentTurnIndex} />
                    </div>
                ))}
            </div>

            <div className="flex-1 flex flex-col items-center justify-center gap-3 h-full min-w-0">
                <VisitDartsBar
                  darts={gameState.currentVisitDarts}
                  canUndo={history.length > 0}
                  onUndoLast={handleUndo}
                  awaitingTakeout={isHoldingTurn || gameState.currentVisitDarts.length >= 3}
                  onNextTurn={advanceImmediately}
                  compact
                />
                <div
                  className={`transition-all duration-500 flex items-center justify-center shrink-0 ${
                    isPadExpanded
                      ? 'h-[min(42vh,400px)] w-[min(42vh,400px)]'
                      : 'h-[min(58vh,580px)] w-[min(58vh,580px)]'
                  }`}
                >
                    <VisualDartboard lastDarts={gameState.currentVisitDarts} highlight={gameState.currentHole} />
                </div>
            </div>

            <div className={`p-5 rounded-[3rem] border-4 transition-all w-52 xl:w-64 flex flex-col items-center justify-center bg-black/50 backdrop-blur-md border-emerald-500/30 shrink-0 ${isPadExpanded ? 'scale-90 opacity-30' : 'scale-100'}`}>
                <p className="text-emerald-400 font-black uppercase text-[10px] tracking-widest mb-1">Target</p>
                <div className="text-[8rem] xl:text-[10rem] font-black leading-none italic text-white drop-shadow-[0_0_50px_rgba(16,185,129,0.3)] tabular-nums">{gameState.currentHole}</div>
                {pendingScore !== null && (
                    <div className="mt-4 p-4 bg-white/5 border border-white/10 rounded-2xl text-center w-full animate-pulse shadow-2xl">
                        <p className={`text-5xl xl:text-6xl font-black italic ${pendingScore <= 0 ? 'text-emerald-400' : 'text-red-500'}`}>{GolfEngine.formatGolfScore(pendingScore)}</p>
                        <p className="text-[8px] font-black text-slate-500 uppercase mt-2 italic">Last Throw</p>
                    </div>
                )}
            </div>
        </div>
      </div>

      {!gameState.isFinished && (
        <div className="w-full flex justify-center z-30">
            <ArcadeNumpad
              activeGooierName={currentPlayer.username}
              dartsThrownCount={gameState.currentVisitDarts.length}
              lastDarts={gameState.currentVisitDarts}
              dartsStatus={dartsStatus}
              canUndo={history.length > 0}
              awaitingTakeout={isHoldingTurn || gameState.currentVisitDarts.length >= 3}
              onUndo={handleUndo}
              onThrow={onThrow}
              onEndTurn={advanceImmediately}
              onToggle={setIsPadExpanded}
              color="#10b981"
              showGolfHazards={true}
            />
        </div>
      )}

      {showStatsOverlay && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-12 bg-black/90 backdrop-blur-2xl">
           <div className="w-full max-w-5xl shadow-2xl">
             <div className="text-center mb-8">
                <p className="text-[#10b981] font-black text-2xl uppercase tracking-[0.5em]">Hole Completed</p>
                <h2 className="text-white font-black italic text-6xl uppercase mt-2">{showStatsOverlay.username}</h2>
             </div>
             <GolfScorecard player={showStatsOverlay} totalHoles={gameState.totalHoles} isActive={true} />
           </div>
        </div>
      )}

      {gameState.isFinished && !recordData && (() => {
        const standings = [...gameState.players].sort((a, b) => a.totalScore - b.totalScore);
        const winner = gameState.players.find(p => p.id === gameState.winnerId) ?? standings[0];
        return (
          <div className="fixed inset-0 z-[1000] bg-black/95 flex items-center justify-center p-6 animate-in zoom-in">
            <div className="relative bg-[#0a0a1a] border-4 border-emerald-500 p-10 rounded-[3rem] max-w-2xl w-full text-center shadow-2xl">
              <p className="text-xs font-black text-emerald-400 uppercase tracking-[0.4em] mb-2">{gameState.totalHoles} Holes Complete</p>
              <h2 className="text-6xl font-black italic text-emerald-400 uppercase mb-6 tracking-tighter">WINNER!</h2>
              <img src={winner.avatar_url} className="w-32 h-32 rounded-full border-4 border-emerald-400 mx-auto mb-4 object-cover bg-black shadow-2xl" alt={winner.username} />
              <p className="text-4xl font-black text-white uppercase italic mb-2">{winner.username}</p>
              <p className="text-4xl font-black text-emerald-400 tabular-nums mb-6">{GolfEngine.formatGolfScore(winner.totalScore)}</p>
              {standings.length > 1 && (
                <div className="bg-black/50 border border-white/10 rounded-2xl p-4 mb-8 space-y-2 text-left">
                  {standings.map((p, idx) => (
                    <div key={p.id} className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/5">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-black text-emerald-400 w-5">#{idx + 1}</span>
                        <img src={p.avatar_url} className="w-8 h-8 rounded-full object-cover bg-black" alt="" />
                        <span className="font-black uppercase text-sm">{p.username}</span>
                      </div>
                      <span className="font-black text-lg tabular-nums text-emerald-300">{GolfEngine.formatGolfScore(p.totalScore)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <button onClick={() => handleStartGame(gameState.totalHoles)} className="bg-emerald-500 text-black py-4 rounded-2xl font-black text-xl hover:bg-emerald-400 transition uppercase italic cursor-pointer">Rematch</button>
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
        type={recordData?.type || 'LOWEST_SCORE'}
        value={recordData?.value || 0}
        playerName={recordData?.name || ''}
        extraRecords={recordData?.extraRecords || []}
        onClose={() => setRecordData(null)}
      />
    </main>
  );
}