'use client';

import { useState, useRef } from 'react';
import { X01Engine } from '@/lib/engines/x01';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { SoundService } from '@/lib/services/soundService';
import { GifService } from '@/lib/services/gifService';
import { VisualDartboard } from '@/components/VisualDartboard';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { ReactionOverlay } from '@/components/ReactionOverlay';
import { NewRecordModal } from '@/components/NewRecordModal';
import { SquadSelect } from '@/components/SquadSelect';
import { GameInfo } from '@/components/GameInfo';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import { Dart } from '@/types/schema';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface X01Player {
  id: string;
  username: string;
  avatar_url: string;
}

export default function X01PlayTest() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [activePlayers, setActivePlayers] = useState<X01Player[]>([]);
  const [currentTurnIndex, setCurrentTurnIndex] = useState(0);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [dartsThrown, setDartsThrown] = useState<Dart[]>([]);
  const [isWin, setIsWin] = useState(false);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [showTargetSelect, setShowTargetSelect] = useState(false);
  const [targetScore, setTargetScore] = useState<number>(501);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [recordData, setRecordData] = useState<{ type: string; value: number; name: string } | null>(null);
  const [isShaking, setIsShaking] = useState(false);
  const [, setIsBustedTurn] = useState(false);
  const [playerStats, setPlayerStats] = useState<Record<string, { totalScored: number, dartCount: number }>>({});
  const [history, setHistory] = useState<Array<{
    currentTurnIndex: number;
    scores: Record<string, number>;
    dartsThrown: Dart[];
    playerStats: Record<string, { totalScored: number; dartCount: number }>;
    isWin: boolean;
    isBustedTurn: boolean;
  }>>([]);
  
  // NEW: Track numpad expansion for board scaling
  const [isPadExpanded, setIsPadExpanded] = useState(false);

  const hasActiveVisitRef = useRef(false);
  const matchIdRef = useRef<string | null>(null);
  const activePlayersRef = useRef<X01Player[]>([]);
  const currentTurnIndexRef = useRef(0);
  const scoresRef = useRef<Record<string, number>>({});
  const dartsThrownRef = useRef<Dart[]>([]);
  const playerStatsRef = useRef<Record<string, { totalScored: number; dartCount: number }>>({});
  const isWinRef = useRef(false);
  const isBustedTurnRef = useRef(false);
  const router = useRouter();

  const advanceTurn = () => {
    const activeMatchId = matchIdRef.current;
    const players = activePlayersRef.current;
    const turnIdx = currentTurnIndexRef.current;
    const visitDarts = dartsThrownRef.current;
    if (!activeMatchId || isWinRef.current || players.length === 0) return;
    if (!hasActiveVisitRef.current && visitDarts.length === 0) return;
    hasActiveVisitRef.current = false;
    const currentPlayer = players[turnIdx];
    if (visitDarts.length > 0 && currentPlayer) {
      void MatchService.saveVisit(activeMatchId, currentPlayer.id, visitDarts, isBustedTurnRef.current);
    }
    const nextIdx = (turnIdx + 1) % players.length;
    dartsThrownRef.current = [];
    isBustedTurnRef.current = false;
    currentTurnIndexRef.current = nextIdx;
    setDartsThrown([]);
    setIsBustedTurn(false);
    setCurrentTurnIndex(nextIdx);
  };

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(advanceTurn);

  const pushHistory = () => {
    setHistory((prev) => [
      ...prev.slice(-29),
      {
        currentTurnIndex: currentTurnIndexRef.current,
        scores: { ...scoresRef.current },
        dartsThrown: [...dartsThrownRef.current],
        playerStats: Object.fromEntries(
          Object.entries(playerStatsRef.current).map(([k, v]) => [k, { ...v }])
        ),
        isWin: isWinRef.current,
        isBustedTurn: isBustedTurnRef.current,
      },
    ]);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    cancelTurnHold();

    const prevSnapshot = history[history.length - 1];
    hasActiveVisitRef.current = prevSnapshot.dartsThrown.length > 0;
    currentTurnIndexRef.current = prevSnapshot.currentTurnIndex;
    scoresRef.current = prevSnapshot.scores;
    dartsThrownRef.current = prevSnapshot.dartsThrown;
    playerStatsRef.current = prevSnapshot.playerStats;
    isWinRef.current = prevSnapshot.isWin;
    isBustedTurnRef.current = prevSnapshot.isBustedTurn;

    setHistory((prev) => prev.slice(0, -1));
    setCurrentTurnIndex(prevSnapshot.currentTurnIndex);
    setScores(prevSnapshot.scores);
    setDartsThrown(prevSnapshot.dartsThrown);
    setPlayerStats(prevSnapshot.playerStats);
    setIsWin(prevSnapshot.isWin);
    setIsBustedTurn(prevSnapshot.isBustedTurn);
    setReactionUrl(null);
    setRecordData(null);
  };

  const endTurnManually = () => {
    if (!matchIdRef.current || isWinRef.current || activePlayersRef.current.length === 0) return;
    pushHistory();
    advanceImmediately();
  };

  // Autodarts Real-Time Hardware Bridge (pre-connects during squad/target selection)
  useAutodarts({
    enabled: !isWin,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      if (matchIdRef.current && !isWinRef.current && !isHoldingRef.current && dartsThrownRef.current.length < 3) {
        void handleThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      if (matchIdRef.current && !isWinRef.current && hasActiveVisitRef.current && dartsThrownRef.current.length > 0) {
        requestTakeoutAdvance();
      }
    },
  });

  const handleSquadConfirmed = (players: X01Player[]) => {
    activePlayersRef.current = players;
    setActivePlayers(players);
    setShowSquadSelect(false);
    setShowTargetSelect(true);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    matchIdRef.current = null;
    isWinRef.current = false;
    dartsThrownRef.current = [];
    hasActiveVisitRef.current = false;
    setMatchId(null);
    setIsWin(false);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    setShowTargetSelect(false);
    setShowSquadSelect(true);
  };

  const handleStartGame = async (selectedTarget: number) => {
    cancelTurnHold();
    setTargetScore(selectedTarget);
    setShowTargetSelect(false);
    setHistory([]);
    setReactionUrl(null);
    setRecordData(null);
    const initialScores: Record<string, number> = {};
    const initialStats: Record<string, { totalScored: number, dartCount: number }> = {};
    activePlayersRef.current.forEach(p => { 
      initialScores[p.id] = selectedTarget; 
      initialStats[p.id] = { totalScored: 0, dartCount: 0 };
    });
    scoresRef.current = initialScores;
    playerStatsRef.current = initialStats;
    dartsThrownRef.current = [];
    currentTurnIndexRef.current = 0;
    isWinRef.current = false;
    isBustedTurnRef.current = false;
    hasActiveVisitRef.current = false;

    setScores(initialScores);
    setPlayerStats(initialStats);
    setDartsThrown([]);
    setCurrentTurnIndex(0);
    setIsWin(false);
    setIsBustedTurn(false);
    try {
      const ids = activePlayersRef.current.map((p) => p.id);
      const id = await MatchService.createMatch(ids[0], `X01_${selectedTarget}`, ids);
      matchIdRef.current = id;
      setMatchId(id);
    } catch (err) { console.error(err); }
  };

  const triggerHype = (cat: 'BOOM' | 'WINNER' | 'RECORD') => {
    setIsShaking(true);
    setReactionUrl(GifService.getRandomGifUrl(cat));
    setTimeout(() => setIsShaking(false), 1000);
  };

  const handleThrow = async (score: number, multiplier: number, label: string) => {
    const activeMatchId = matchIdRef.current;
    const currentDarts = dartsThrownRef.current;
    if (!activeMatchId || isWinRef.current || isHoldingRef.current || currentDarts.length >= 3) return;
    const currentPlayer = activePlayersRef.current[currentTurnIndexRef.current];
    if (!currentPlayer) return;

    pushHistory();
    hasActiveVisitRef.current = true;

    const currentScore = scoresRef.current[currentPlayer.id];
    const dart: Dart = { score, multiplier, raw: label };
    const willWin = X01Engine.checkWin(currentScore, dart, true);
    const willBust = X01Engine.checkBust(currentScore, dart, true);
    const newDarts = [...currentDarts, dart];
    const priorVisitPoints = currentDarts.reduce((s, d) => s + (d.score * d.multiplier), 0);

    if (willWin) {
      cancelTurnHold();
      hasActiveVisitRef.current = false;
      isWinRef.current = true;
      dartsThrownRef.current = newDarts;
      const nextScores = { ...scoresRef.current, [currentPlayer.id]: 0 };
      const prevStat = playerStatsRef.current[currentPlayer.id] || { totalScored: 0, dartCount: 0 };
      const nextStats = {
        ...playerStatsRef.current,
        [currentPlayer.id]: {
          totalScored: prevStat.totalScored + (score * multiplier),
          dartCount: prevStat.dartCount + 1,
        },
      };
      scoresRef.current = nextScores;
      playerStatsRef.current = nextStats;

      setIsWin(true);
      setDartsThrown(newDarts);
      setScores(nextScores);
      setPlayerStats(nextStats);
      const totalDarts = nextStats[currentPlayer.id].dartCount;
      void MatchService.saveVisit(activeMatchId, currentPlayer.id, newDarts, false);
      const wasRecord = await StatsService.updateRecord(`X01_${targetScore}`, 'FEWEST_DARTS', currentPlayer.id, totalDarts, activeMatchId);
      if (wasRecord) {
        SoundService.play('record');
        triggerHype('RECORD');
        setRecordData({ type: 'FEWEST_DARTS', value: totalDarts, name: currentPlayer.username });
      } else {
        SoundService.play('win');
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
      }
      await MatchService.finishMatch(activeMatchId, currentPlayer.id);
    } else if (willBust) {
      isBustedTurnRef.current = true;
      dartsThrownRef.current = newDarts;
      const nextScores = { ...scoresRef.current, [currentPlayer.id]: currentScore + priorVisitPoints };
      const prevStat = playerStatsRef.current[currentPlayer.id] || { totalScored: 0, dartCount: 0 };
      const nextStats = {
        ...playerStatsRef.current,
        [currentPlayer.id]: {
          totalScored: Math.max(0, prevStat.totalScored - priorVisitPoints),
          dartCount: prevStat.dartCount + 1,
        },
      };
      scoresRef.current = nextScores;
      playerStatsRef.current = nextStats;

      setIsBustedTurn(true);
      setDartsThrown(newDarts);
      setScores(nextScores);
      setPlayerStats(nextStats);
      SoundService.play('bust');
      setReactionUrl(GifService.getRandomGifUrl('BUST'));
      markTurnComplete();
    } else {
      const prevStat = playerStatsRef.current[currentPlayer.id] || { totalScored: 0, dartCount: 0 };
      const nextStats = {
        ...playerStatsRef.current,
        [currentPlayer.id]: {
          totalScored: prevStat.totalScored + (score * multiplier),
          dartCount: prevStat.dartCount + 1,
        },
      };
      const nextScores = { ...scoresRef.current, [currentPlayer.id]: currentScore - (score * multiplier) };
      playerStatsRef.current = nextStats;
      scoresRef.current = nextScores;
      dartsThrownRef.current = newDarts;

      setPlayerStats(nextStats);
      setScores(nextScores);
      setDartsThrown(newDarts);
      if (newDarts.length === 3) {
        if (newDarts.reduce((s, d) => s + (d.score * d.multiplier), 0) === 180) {
          SoundService.play('180');
          triggerHype('BOOM');
        }
        markTurnComplete();
      }
    }
  };

  if (showSquadSelect) return <SquadSelect gameName="X01 Classic" onStart={handleSquadConfirmed} onCancel={() => router.push('/')} />;
  if (showTargetSelect) return (
    <main className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-6 text-white">
      <h2 className="text-5xl font-black italic text-white mb-2 uppercase tracking-tighter">SET DISTANCE</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl mt-12">
        <button onClick={() => handleStartGame(301)} className="bg-slate-900 border-4 border-slate-800 p-12 rounded-[3rem] text-center hover:border-blue-500 transition-all active:scale-95 shadow-2xl">
          <h3 className="text-8xl font-black italic text-white mb-2">301</h3>
        </button>
        <button onClick={() => handleStartGame(501)} className="bg-slate-900 border-4 border-slate-800 p-12 rounded-[3rem] text-center hover:border-blue-500 transition-all active:scale-95 shadow-2xl">
          <h3 className="text-8xl font-black italic text-white mb-2">501</h3>
        </button>
      </div>
    </main>
  );

  if (!matchId) return null;
  const activeUser = activePlayers[currentTurnIndex];

  return (
    <main className={`h-screen w-full grid grid-rows-[80px_1fr_min-content] bg-[#020205] text-white overflow-hidden relative transition-all duration-500 ${isShaking ? 'animate-shake' : ''}`}>
      
      {/* 1. HUD */}
      <div className="w-full bg-black/40 border-b border-white/5 p-4 z-20 shrink-0 overflow-hidden">
        <div className="max-w-[1800px] mx-auto flex justify-between items-center gap-10 h-full">
          <Link href="/" className="bg-red-600 hover:bg-red-500 border-2 border-red-400 px-8 py-3 rounded-full text-xs font-black uppercase italic tracking-widest text-white shrink-0 shadow-lg">Quit</Link>
          <div className="flex-grow flex justify-center gap-6">
            {activePlayers.map((p, idx) => {
              const isActive = idx === currentTurnIndex;
              return (
                <div key={p.id} className={`flex items-center gap-4 px-6 py-3 rounded-2xl border-2 transition-all duration-500 min-w-[220px] ${isActive && !isWin ? 'border-blue-500 bg-blue-900/20 shadow-lg scale-105' : 'border-slate-800 bg-slate-900/40 opacity-40'}`}>
                  <img src={p.avatar_url} className="w-12 h-12 rounded-full border-2 border-white/20 object-cover bg-black" alt="" />
                  <div>
                    <p className="text-[9px] font-black uppercase text-blue-400 tracking-widest leading-none mb-1">{p.username}</p>
                    <p className="text-4xl font-black tabular-nums tracking-tighter leading-none">{scores[p.id]}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="shrink-0 flex gap-4 items-center">
            <AutodartsStatusBadge />
            <GameInfo title="X01" color="#2563eb" rules={[`Start at ${targetScore}.`, "First to 0 wins.", "Must finish on a DOUBLE."]} />
          </div>
        </div>
      </div>

      {/* 2. ARENA (Responsive scaling based on Numpad) */}
      <div className="relative z-10 flex flex-row items-center justify-between h-full overflow-hidden">
        <div className="flex-1 flex flex-col items-center justify-center h-full gap-3 px-4 md:px-8 py-2 min-w-0">
          <VisitDartsBar
            darts={dartsThrown}
            showTotal={true}
            canUndo={history.length > 0}
            onUndoLast={handleUndo}
            awaitingTakeout={isHoldingTurn || dartsThrown.length >= 3}
            onNextTurn={endTurnManually}
          />
          <div
            className={`transition-all duration-500 flex items-center justify-center shrink-0 ${
              isPadExpanded
                ? 'h-[min(45vh,430px)] w-[min(45vh,430px)]'
                : 'h-[min(67vh,680px)] w-[min(67vh,680px)]'
            }`}
          >
            <VisualDartboard lastDarts={dartsThrown} />
          </div>
        </div>

        <div className="w-[280px] xl:w-[310px] flex flex-col gap-3 p-5 bg-black/40 border-l border-white/5 h-full justify-center shrink-0">
          <h3 className="text-[10px] font-black text-slate-500 uppercase tracking-[0.4em] mb-2 px-2 border-l-4 border-blue-600 pl-4 italic">Round Strength (PPR)</h3>
          {activePlayers.map((p, idx) => {
            const stat = playerStats[p.id];
            const ppr = stat && stat.dartCount > 0 ? ((stat.totalScored / stat.dartCount) * 3).toFixed(1) : "0.0";
            return (
              <div key={p.id} className={`flex items-center justify-between p-3 rounded-2xl border-2 transition-all duration-500 ${idx === currentTurnIndex ? 'bg-cyan-500/10 border-cyan-400 shadow-md' : 'bg-black/20 border-white/5 opacity-50'}`}>
                <div className="flex items-center gap-3">
                  <img src={p.avatar_url} className="w-10 h-10 rounded-full object-cover bg-black" alt="" />
                  <div>
                    <p className="text-[9px] font-black text-slate-400 uppercase leading-none">{p.username}</p>
                    <p className="text-2xl font-black italic text-white tabular-nums mt-1 leading-none">{ppr}</p>
                  </div>
                </div>
                {idx === currentTurnIndex && <div className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. COLLAPSIBLE CONSOLE */}
      {!isWin && (
        <div className="w-full flex justify-center z-30 pb-0 shrink-0">
          <ArcadeNumpad 
            activeGooierName={activeUser?.username || "Gooier"}
            dartsThrownCount={dartsThrown.length}
            lastDarts={dartsThrown}
            canUndo={history.length > 0}
            awaitingTakeout={isHoldingTurn || dartsThrown.length >= 3}
            onUndo={handleUndo}
            onThrow={handleThrow}
            onEndTurn={endTurnManually}
            onToggle={(expanded) => setIsPadExpanded(expanded)}
            color="#2563eb"
          />
        </div>
      )}

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
      <NewRecordModal
        show={!!recordData}
        type={recordData?.type || 'FEWEST_DARTS'}
        value={recordData?.value || 0}
        playerName={recordData?.name || ''}
        onClose={() => setRecordData(null)}
      />

      {isWin && (
          <div className="fixed inset-0 z-[1000] bg-black/95 flex flex-col items-center justify-center p-6 animate-in zoom-in">
              <h2 className="text-[12rem] font-black italic text-blue-500 uppercase mb-8 tracking-tighter">FINISH!</h2>
              <div className="flex flex-col items-center mb-12">
                  <img src={activeUser?.avatar_url} className="w-56 h-56 rounded-full border-8 border-blue-500 shadow-2xl mb-8 object-cover bg-black" alt="" />
                  <p className="text-5xl font-black text-white uppercase italic tracking-tighter">{activeUser?.username} Dominates</p>
              </div>
              <div className="flex flex-col items-center gap-4 w-full max-w-xl">
                <div className="grid grid-cols-2 gap-4 w-full">
                  <button onClick={() => handleStartGame(targetScore)} className="bg-white text-black py-4 rounded-2xl font-black text-xl hover:bg-blue-400 transition shadow-lg uppercase italic cursor-pointer">Rematch</button>
                  <button onClick={() => router.push('/')} className="bg-slate-900 text-white border border-slate-700 py-4 rounded-2xl font-black text-xl hover:bg-red-600 transition shadow-lg uppercase italic cursor-pointer">Lobby</button>
                </div>
                <button onClick={handleChangePlayers} className="w-full bg-slate-800/80 text-slate-200 border border-slate-600 py-3.5 rounded-2xl font-black text-sm hover:bg-slate-700 hover:text-white transition uppercase tracking-wider italic cursor-pointer">Rematch with Different Players</button>
                {history.length > 0 && (
                  <button onClick={handleUndo} className="w-full bg-amber-500/20 border-2 border-amber-400 text-amber-300 py-3 rounded-2xl font-black text-lg hover:bg-amber-500/30 transition shadow-lg uppercase italic tracking-tighter cursor-pointer">Undo Last Dart</button>
                )}
              </div>
          </div>
      )}
    </main>
  );
}